package httpapi

import (
	"bytes"
	"crypto/rsa"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"re-id/internal/auth"
	"re-id/internal/config"
	"re-id/internal/db"
	"re-id/internal/repo"
	"strings"
	"testing"
	"time"
)

func TestRedirect(t *testing.T) {
	for uri, want := range map[string]bool{"http://localhost:3001/callback": true, "https://demo.example/cb": true, "http://demo.example/": false, "https://demo.example/#no": false, "//example.org": false, "https://user@example.com": false} {
		if redirectOK(uri) != want {
			t.Error(uri)
		}
	}
}
func TestFlow(t *testing.T) {
	dsn := os.Getenv("REID_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	t.Setenv("OIDC_KEY_FILE", "")
	ctx := t.Context()
	pool, e := db.Connect(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Close()
	if e = db.ApplyMigrations(ctx, pool, "../../migrations"); e != nil {
		t.Fatal(e)
	}
	rp := &repo.Repo{Pool: pool}
	org, user, e := rp.CreateOrgAndAdmin(ctx, "QA", uuid.NewString(), "qa@example.org", "")
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Exec(ctx, "DELETE FROM organizations WHERE id=$1", org)
	if e = rp.SetEmailVerified(ctx, user); e != nil {
		t.Fatal(e)
	}
	const issuer = "http://localhost:3000"
	const redirect = "http://localhost:3001/callback"
	client := folioClient
	secret := randomToken()
	_, e = pool.Exec(ctx, `INSERT INTO applications(org_id,name,client_id,client_secret_hash,redirect_uris) VALUES ($1,'Demo',$2,$3,ARRAY[$4]::text[])`, org, client, digest(secret), redirect)
	if e != nil {
		t.Fatal(e)
	}
	sid, e := rp.CreateSession(ctx, user, sessionTTL(config.Config{}), "password")
	if e != nil {
		t.Fatal(e)
	}
	var otherUser uuid.UUID
	if e = pool.QueryRow(ctx, "INSERT INTO users(org_id,email,email_verified) VALUES($1,'second@example.org',true) RETURNING id", org).Scan(&otherUser); e != nil {
		t.Fatal(e)
	}
	otherToken, e := rp.CreateSession(ctx, otherUser, sessionTTL(config.Config{}), "password")
	if e != nil {
		t.Fatal(e)
	}
	var otherSID uuid.UUID
	if e = pool.QueryRow(ctx, "SELECT id FROM sessions WHERE token_hash=$1", digest(otherToken)).Scan(&otherSID); e != nil {
		t.Fatal(e)
	}
	router := chi.NewRouter()
	Mount(router, config.Config{AllowLocalDev: true, PublicIssuerURL: issuer}, rp)
	var access string
	call := func(path string, f url.Values, status int) *httptest.ResponseRecorder {
		t.Helper()
		method := "GET"
		if f != nil {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(f.Encode()))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("Origin", issuer)
		if path == "/oauth/token" {
			r.SetBasicAuth(client, secret)
		} else if path == "/userinfo" {
			r.Header.Set("Authorization", "Bearer "+access)
		}
		r.AddCookie(&http.Cookie{Name: "reid_session", Value: sid})
		r.AddCookie(&http.Cookie{Name: accountCookie, Value: otherToken})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s got %d want %d %s", path, w.Code, status, w.Body.String())
		}
		return w
	}
	v := randomToken()
	q := url.Values{"client_id": {client}, "redirect_uri": {redirect}, "response_type": {"code"}, "state": {"abc"}, "nonce": {"nonce"}, "scope": {"openid email profile offline_access"}, "code_challenge": {challenge(v)}, "code_challenge_method": {"S256"}}
	path := "/oauth/authorize?" + q.Encode()
	loginRequest := httptest.NewRequest("GET", path, nil)
	pending := httptest.NewRecorder()
	router.ServeHTTP(pending, loginRequest)
	if pending.Code != 303 {
		t.Fatal("expected login")
	}
	var flow *http.Cookie
	for _, c := range pending.Result().Cookies() {
		if c.Name == "reid_continue" {
			flow = c
		}
	}
	if flow == nil {
		t.Fatal("missing continuation")
	}
	decoded, valid := decodeContinuation(flow.Value)
	if !valid || decoded.Encode() != q.Encode() {
		t.Fatal("wrong continuation")
	}
	confirm := httptest.NewRequest("POST", path, strings.NewReader("accept=no"))
	confirm.Header.Set("Origin", issuer)
	confirm.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	confirm.AddCookie(flow)
	confirm.AddCookie(&http.Cookie{Name: "reid_session", Value: sid})
	done := httptest.NewRecorder()
	router.ServeHTTP(done, confirm)
	cleared := false
	for _, c := range done.Result().Cookies() {
		if c.Name == "reid_continue" && c.MaxAge < 0 {
			cleared = true
		}
	}
	if !cleared || done.Code != 303 {
		t.Fatal("continuation must be consumed after consent")
	}
	chooser := call(path, nil, 200).Body.String()
	if !strings.Contains(chooser, "qa@example.org") || !strings.Contains(chooser, "second@example.org") {
		t.Fatal("missing account")
	}
	// Active cookie still points at the first user; selecting the second must issue a code for the second.
	other := call(path, url.Values{"account": {otherSID.String()}}, 303)
	indexRequest := httptest.NewRequest("POST", folioPath, nil)
	indexRequest.Header.Set("Origin", issuer)
	indexRequest.Header.Set("Sec-Fetch-Site", "same-origin")
	indexRequest.Header.Set("X-Folio-Widget", "1")
	for _, c := range other.Result().Cookies() {
		if c.Name == "__Secure-folio_index" {
			indexRequest.AddCookie(c)
		}
	}
	indexResponse := httptest.NewRecorder()
	router.ServeHTTP(indexResponse, indexRequest)
	var rows []map[string]string
	if json.Unmarshal(indexResponse.Body.Bytes(), &rows) != nil || len(rows) != 2 || rows[0]["id"] != otherSID.String() || len(rows[0]) != 3 {
		t.Fatal("expected only display fields for both eligible accounts")
	}
	otherURL, _ := url.Parse(other.Header().Get("Location"))
	var codeUID uuid.UUID
	if e = pool.QueryRow(ctx, "SELECT user_id FROM oauth_authorization_codes WHERE code=$1", digest(otherURL.Query().Get("code"))).Scan(&codeUID); e != nil || codeUID != otherUser {
		t.Fatal("wrong selected subject", e)
	}

	call(path+"&state=x", nil, 400)
	var sessionID uuid.UUID
	if e = pool.QueryRow(ctx, "SELECT id FROM sessions WHERE token_hash=$1", digest(sid)).Scan(&sessionID); e != nil {
		t.Fatal(e)
	}
	call(path, url.Values{"accept": {"yes"}}, 400)
	call(path, url.Values{"account": {uuid.NewString()}}, 400)
	res := call(path, url.Values{"account": {sessionID.String()}}, 303)
	u, _ := url.Parse(res.Header().Get("Location"))
	if u.Query().Get("state") != "abc" || u.Query().Get("code") == "" {
		t.Fatal("callback")
	}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {u.Query().Get("code")}, "redirect_uri": {redirect}, "code_verifier": {randomToken()}}
	call("/oauth/token", form, 400)
	form.Set("code_verifier", v)
	var tokens map[string]any
	json.Unmarshal(call("/oauth/token", form, 200).Body.Bytes(), &tokens)
	call("/oauth/token", form, 400)
	var keys struct{ Keys []map[string]string }
	json.Unmarshal(call("/.well-known/jwks.json", nil, 200).Body.Bytes(), &keys)
	n, _ := raw.DecodeString(keys.Keys[0]["n"])
	token, e := jwt.Parse(tokens["id_token"].(string), func(t *jwt.Token) (any, error) { return &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: 65537}, nil }, jwt.WithAudience(client), jwt.WithIssuer(issuer), jwt.WithValidMethods([]string{"RS256"}))
	if e != nil || token.Claims.(jwt.MapClaims)["nonce"] != "nonce" {
		t.Fatal("id token", e)
	}
	access = tokens["access_token"].(string)
	if !strings.Contains(call("/userinfo", nil, 200).Body.String(), user.String()) {
		t.Fatal("subject")
	}
	rf := url.Values{"grant_type": {"refresh_token"}, "refresh_token": {tokens["refresh_token"].(string)}}
	json.Unmarshal(call("/oauth/token", rf, 200).Body.Bytes(), &tokens)
	call("/oauth/token", rf, 400)
	call("/oauth/logout", url.Values{"accept": {"yes"}}, 303)
	call("/userinfo", nil, 401)
	rf.Set("refresh_token", tokens["refresh_token"].(string))
	call("/oauth/token", rf, 400)
}

func TestFactorsAndEmail(t *testing.T) {
	dsn := os.Getenv("REID_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	t.Setenv("OIDC_KEY_FILE", "")
	t.Setenv("MFA_KEY", strings.Repeat("12", 32))
	ctx := t.Context()
	pool, e := db.Connect(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Close()
	if e = db.ApplyMigrations(ctx, pool, "../../migrations"); e != nil {
		t.Fatal(e)
	}
	rp := &repo.Repo{Pool: pool}
	addr := randomToken() + "@example.org"
	addr = strings.ToLower(addr)
	hash, _ := auth.HashPassword("test-password")
	org, uid, e := rp.CreateOrgAndAdmin(ctx, "QA", uuid.NewString(), addr, hash)
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Exec(ctx, "DELETE FROM organizations WHERE id=$1", org)
	cfg := config.Config{AllowLocalDev: true, PublicIssuerURL: "http://localhost:3000", AuthEmailSecret: randomToken()}
	router := chi.NewRouter()
	Mount(router, cfg, rp)
	jar := map[string]string{}
	post := func(path string, data map[string]string, want int) map[string]any {
		t.Helper()
		buf, _ := json.Marshal(data)
		req := httptest.NewRequest("POST", path, bytes.NewReader(buf))
		req.Header.Set("Origin", cfg.PublicIssuerURL)
		req.Header.Set("Content-Type", "application/json")
		for k, v := range jar {
			req.AddCookie(&http.Cookie{Name: k, Value: v})
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s got %d want %d", path, w.Code, want)
		}
		for _, c := range w.Result().Cookies() {
			jar[c.Name] = c.Value
		}
		var out map[string]any
		json.Unmarshal(w.Body.Bytes(), &out)
		return out
	}
	login := map[string]string{"email": addr, "password": "test-password"}
	post("/api/v1/auth/password/login", login, 403)
	tok, _ := auth.SignEmailLoginToken([]byte(cfg.AuthEmailSecret), addr, org.String(), time.Minute)
	body := map[string]string{"token": tok}
	jar["reid_session"] = post("/api/v1/auth/email/verify", body, 200)["session_token"].(string)
	post("/api/v1/auth/email/verify", body, 400)
	appClient := randomToken()
	_, e = pool.Exec(ctx, "INSERT INTO applications(org_id,name,client_id,redirect_uris) VALUES($1,'Return',$2,ARRAY['https://example.org/cb'])", org, appClient)
	if e != nil {
		t.Fatal(e)
	}
	flow := url.Values{"client_id": {appClient}, "redirect_uri": {"https://example.org/cb"}, "response_type": {"code"}, "state": {"app-flow"}, "scope": {"openid email"}, "code_challenge": {challenge(randomToken())}, "code_challenge_method": {"S256"}}
	encoded := raw.EncodeToString([]byte(flow.Encode()))
	signed, e := auth.SignAppEmailLoginToken([]byte(cfg.AuthEmailSecret), addr, org.String(), appClient, digest(encoded), time.Minute)
	if e != nil {
		t.Fatal(e)
	}
	appBody := map[string]string{"token": signed}
	verify := "/api/v1/auth/email/verify"
	if post(verify, appBody, 400)["error"] != "login_flow_missing" {
		t.Fatal("missing continuation")
	}
	flow.Set("state", "different")
	appBody["continuation"] = raw.EncodeToString([]byte(flow.Encode()))
	if post(verify, appBody, 400)["error"] != "login_flow_missing" {
		t.Fatal("wrong continuation")
	}
	appBody["continuation"] = encoded
	if post(verify, appBody, 200)["ok"] != true {
		t.Fatal("original flow should work")
	}
	post(verify, appBody, 400)
	other, _, e := rp.CreateOrgAndAdmin(ctx, "Other", uuid.NewString(), "other@example.org", hash)
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Exec(ctx, "DELETE FROM organizations WHERE id=$1", other)
	_, e = pool.Exec(ctx, `INSERT INTO applications(org_id,name,client_id,redirect_uris) VALUES($1,'Other',$2,ARRAY['https://example.org/cb'])`, other, addr)
	if e != nil {
		t.Fatal(e)
	}
	login["client_id"] = addr
	post("/api/v1/auth/password/login", login, 401)
	delete(login, "client_id")
	post("/oauth/passkey?kind=register&step=start", nil, 200)
	post("/oauth/passkey?kind=register&step=finish", nil, 403)
	secret := post("/oauth/factor", map[string]string{"op": "begin"}, 200)["secret"].(string)
	code, _ := totp.GenerateCode(secret, time.Now())
	post("/oauth/factor", map[string]string{"op": "enable", "code": code}, 200)
	delete(jar, "reid_session")
	out := post("/api/v1/auth/password/login", login, 200)
	if out["session_token"] != nil {
		t.Fatal("missing second factor")
	}
	jar["reid_otp"] = out["otp_ticket"].(string)
	post("/oauth/factor", map[string]string{"op": "verify", "code": "invalid"}, 403)
	_, e = pool.Exec(ctx, "UPDATE users SET totp_step=-1 WHERE id=$1", uid)
	if e != nil {
		t.Fatal(e)
	}
	jar["reid_otp"] = post("/api/v1/auth/password/login", login, 200)["otp_ticket"].(string)
	code, _ = totp.GenerateCode(secret, time.Now())
	post("/oauth/factor", map[string]string{"op": "verify", "code": code}, 200)
	if jar["reid_session"] == "" {
		t.Fatal("no session")
	}
	post("/oauth/factor", map[string]string{"op": "verify", "code": code}, 400)
}

func TestBrowserFormOrigin(t *testing.T) {
	t.Setenv("OIDC_KEY_FILE", "")
	router := chi.NewRouter()
	Mount(router, config.Config{AllowLocalDev: true, PublicIssuerURL: "http://localhost:3000"}, &repo.Repo{})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest("GET", "/oauth/logout", nil))
	if w.Code != 200 || w.Header().Get("Referrer-Policy") != "strict-origin" {
		t.Fatal("native form POST must preserve Origin without exposing query parameters")
	}
}
