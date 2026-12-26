package httpapi

import (
	"crypto/rsa"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"re-id/internal/config"
	"re-id/internal/db"
	"re-id/internal/repo"
	"strings"
	"testing"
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
	client := randomToken()
	secret := randomToken()
	_, e = pool.Exec(ctx, `INSERT INTO applications(org_id,name,client_id,client_secret_hash,redirect_uris) VALUES ($1,'Demo',$2,$3,ARRAY[$4]::text[])`, org, client, digest(secret), redirect)
	if e != nil {
		t.Fatal(e)
	}
	sid, e := rp.CreateSession(ctx, user, sessionTTL(config.Config{}), "password")
	if e != nil {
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
	call(path, nil, 200)
	call(path+"&state=x", nil, 400)
	res := call(path, url.Values{"accept": {"yes"}}, 303)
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
