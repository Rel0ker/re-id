package httpapi

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html/template"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"re-id/internal/config"
	"re-id/internal/repo"
)

type provider struct {
	*repo.Repo
	cfg config.Config
	key *rsa.PrivateKey
	kid string
}

var raw = base64.RawURLEncoding

func digest(s string) string    { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func randomToken() string       { b := make([]byte, 32); _, _ = rand.Read(b); return raw.EncodeToString(b) }
func challenge(s string) string { b := sha256.Sum256([]byte(s)); return raw.EncodeToString(b[:]) }
func fail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
func once(rp *repo.Repo, r *http.Request, s string) bool {
	tag, e := rp.Pool.Exec(r.Context(), `INSERT INTO login_challenges VALUES ($1,'{}',now()+interval '24 hours') ON CONFLICT DO NOTHING`, digest(s))
	return e == nil && tag.RowsAffected() == 1
}
func cookie(r *http.Request, name string) string {
	c, e := r.Cookie(name)
	if e != nil {
		return ""
	}
	return c.Value
}
func (p *provider) set(w http.ResponseWriter, name, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: age, HttpOnly: true, Secure: strings.HasPrefix(p.cfg.PublicIssuerURL, "https://"), SameSite: http.SameSiteLaxMode})
}
func mountOIDC(r chi.Router, cfg config.Config, rp *repo.Repo) {
	b, e := os.ReadFile(os.Getenv("OIDC_KEY_FILE"))
	var k *rsa.PrivateKey
	if e == nil {
		k, e = jwt.ParseRSAPrivateKeyFromPEM(b)
	} else if os.Getenv("OIDC_KEY_FILE") == "" && cfg.AllowLocalDev && strings.HasPrefix(cfg.PublicIssuerURL, "http://localhost:") {
		k, e = rsa.GenerateKey(rand.Reader, 2048)
	}
	if e != nil || k.N.BitLen() < 2048 {
		panic("configure OIDC_KEY_FILE with RSA key >=2048 bits")
	}
	p := &provider{rp, cfg, k, digest(string(k.N.Bytes()))[:20]}
	r.Get("/.well-known/openid-configuration", discovery(cfg))
	r.Get("/.well-known/jwks.json", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"keys": []any{map[string]string{"kty": "RSA", "use": "sig", "alg": "RS256", "kid": p.kid, "n": raw.EncodeToString(k.N.Bytes()), "e": raw.EncodeToString(big.NewInt(int64(k.E)).Bytes())}}})
	})
	r.Group(func(r chi.Router) {
		r.Use(maxBody(65536), limit(rp), func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				w.Header().Set("Referrer-Policy", "strict-origin")
				w.Header().Set("X-Frame-Options", "DENY")
				if r.Method == "POST" && r.URL.Path != "/oauth/token" && r.URL.Path != "/userinfo" && !validBrowserOrigin(cfg, r) {
					fail(w, 403, "invalid_origin")
					return
				}
				next.ServeHTTP(w, r)
			})
		})
		r.Post("/oauth/member", p.member)
		r.Get("/oauth/providers", p.providers)
		r.Post("/oauth/external/{name}", p.external)
		r.Get("/oauth/external/{name}/callback", p.external)
		r.Get("/oauth/security", p.security)
		r.Post("/oauth/security", p.security)
		r.Post("/oauth/factor", p.factor)
		r.Get("/oauth/factor/options", p.factorOptions)
		r.Post("/oauth/passkey", p.passkey)
		r.Get("/oauth/app", p.app)
		r.Post(folioPath, p.folioAccounts)
		r.Get("/oauth/accounts", p.accounts)
		r.Post("/oauth/accounts", p.accounts)
		r.Get("/oauth/authorize", p.authorize)
		r.Post("/oauth/authorize", p.authorize)
		r.Get("/oauth/logout", p.logout)
		r.Post("/oauth/logout", p.logout)
		r.Post("/oauth/token", p.token)
		r.Get("/userinfo", p.info)
		r.Post("/userinfo", p.info)
	})
}

var verifier = regexp.MustCompile(`^[A-Za-z0-9._~-]{43,128}$`)

func redirectOK(uri string) bool {
	u, e := url.Parse(uri)
	return e == nil && u.Hostname() != "" && u.User == nil && !strings.ContainsAny(uri, "#\\") && (u.Scheme == "https" || u.Scheme == "http" && config.IsLoopbackHost(u.Hostname()))
}
func decodeContinuation(value string) (url.Values, bool) {
	if value == "" || len(value) > 3700 {
		return nil, false
	}
	decoded, e := raw.Strict().DecodeString(value)
	if e != nil {
		return nil, false
	}
	q, e := url.ParseQuery(string(decoded))
	return q, e == nil && validRequest(q)
}
func validRequest(q url.Values) bool {
	for _, v := range q {
		if len(v) != 1 {
			return false
		}
	}
	b, e := raw.Strict().DecodeString(q.Get("code_challenge"))
	if e != nil || len(b) != 32 || q.Get("code_challenge_method") != "S256" || q.Get("response_type") != "code" || !redirectOK(q.Get("redirect_uri")) || q.Get("state") == "" {
		return false
	}
	scopes := strings.Fields(q.Get("scope"))
	for _, s := range scopes {
		if !slices.Contains([]string{"openid", "email", "profile", "offline_access"}, s) {
			return false
		}
	}
	return slices.Contains(scopes, "openid")
}

var consent = template.Must(template.New("consent").Parse(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ReID · Подтверждение</title>
<style>body{background:#f3f5fa;color:#192338;font:16px/1.5 system-ui;margin:12vh auto;padding:18px;max-width:440px}main{background:white;border-radius:26px;padding:32px;overflow-wrap:anywhere}button{border:none;background:#154ce0;color:white;border-radius:12px;padding:14px;font:inherit;width:100%;margin:6px 0;cursor:pointer}button+button{background:#edf1fa;color:#213564}b{color:#154ce0}</style>
<main><b>ReID</b><h2>{{.Title}}</h2><p>{{.Email}}</p>{{if .App}}<p>Приложение «{{.App}}» ({{.Host}}) запрашивает доступ к данным аккаунта.</p><p>{{.Scope}}</p>{{end}}
<form method="post"><button name="accept" value="yes">{{.Action}}</button><button name="accept" value="no">Отмена</button></form></main></html>`))

func (p *provider) authorize(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	ctx := r.Context()
	if !validRequest(q) {
		fail(w, 400, "invalid_request")
		return
	}
	id, uri := q.Get("client_id"), q.Get("redirect_uri")
	var org, app uuid.UUID
	var name string
	var admin, maintenance bool
	var methods map[string]bool
	e := p.Pool.QueryRow(ctx, `SELECT org_id,id,name,admins_only_login,maintenance_mode,login_methods FROM applications WHERE client_id=$1 AND $2=ANY(redirect_uris)`, id, uri).Scan(&org, &app, &name, &admin, &maintenance, &methods)
	if e != nil {
		fail(w, 400, "invalid_client_or_redirect")
		return
	}
	if maintenance {
		fail(w, 503, "temporarily_unavailable")
		return
	}
	accounts := p.savedAccounts(r, org, app, admin, methods)
	action := r.PostFormValue("accept")
	if (r.Method == "GET" && len(accounts) == 0) || (r.Method == "POST" && action == "add") {
		if len(r.URL.RawQuery) > 2700 {
			fail(w, 400, "request_too_long")
			return
		}
		p.set(w, "reid_continue", raw.EncodeToString([]byte(q.Encode())), 1800)
		http.Redirect(w, r, "/connect?client="+url.QueryEscape(id), 303)
		return
	}
	u, _ := url.Parse(uri)
	if r.Method == "GET" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		labels := map[string]string{"openid": "Идентификатор", "profile": "Профиль", "email": "Почта", "offline_access": "Обновление доступа"}
		var names []string
		for _, scope := range strings.Fields(q.Get("scope")) {
			names = append(names, labels[scope])
		}
		accountChooser.Execute(w, map[string]any{"App": name, "Host": u.Host, "Accounts": accounts, "Scope": strings.Join(names, ", ")})
		return
	}
	v := u.Query()
	v.Set("state", q.Get("state"))
	v.Set("iss", p.cfg.PublicIssuerURL)
	if action == "no" {
		v.Set("error", "access_denied")
	} else {
		a, ok := selectedAccount(accounts, r.PostFormValue("account"))
		if !ok {
			fail(w, 400, "account_unavailable")
			return
		}
		code := randomToken()
		_, e = p.Pool.Exec(ctx, `INSERT INTO oauth_authorization_codes(code,client_id,user_id,redirect_uri,code_challenge,code_challenge_method,scope,expires_at,sid,nonce) VALUES($1,$2,$3,$4,$5,'S256',$6,now()+interval '90 seconds',$7,$8)`, digest(code), id, a.UID, uri, q.Get("code_challenge"), q.Get("scope"), a.SID, q.Get("nonce"))
		if e != nil {
			fail(w, 500, "server_error")
			return
		}
		p.activateAccount(w, r, a.Token, int(time.Until(a.Expires).Seconds())+1)
		v.Set("code", code)
	}
	if pending, ok := decodeContinuation(cookie(r, "reid_continue")); ok && pending.Encode() == q.Encode() {
		p.set(w, "reid_continue", "", -1)
	}

	u.RawQuery = v.Encode()
	http.Redirect(w, r, u.String(), 303)
}
func (p *provider) logout(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		consent.Execute(w, map[string]string{"Title": "Выйти из текущего аккаунта ReID?", "Action": "Выйти"})
		return
	}
	if r.PostFormValue("accept") == "yes" {
		if e := p.RevokeSession(r.Context(), cookie(r, "reid_session")); e != nil && e != repo.ErrNotFound {
			fail(w, 500, "server_error")
			return
		}
		p.forgetAccount(w, r)
		p.set(w, "reid_continue", "", -1)
	}
	http.Redirect(w, r, "/", 303)
}
func (p *provider) token(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if r.ParseForm() != nil {
		fail(w, 400, "invalid_request")
		return
	}
	f := r.PostForm
	for _, v := range f {
		if len(v) != 1 {
			fail(w, 400, "invalid_request")
			return
		}
	}
	id, secret, basic := r.BasicAuth()
	if basic {
		if f.Has("client_secret") || f.Has("client_id") {
			fail(w, 400, "invalid_request")
			return
		}
		id, _ = url.QueryUnescape(id)
		secret, _ = url.QueryUnescape(secret)
	} else {
		id = f.Get("client_id")
		secret = f.Get("client_secret")
	}
	var hash string
	if secret == "" || p.Pool.QueryRow(ctx, `SELECT client_secret_hash FROM applications WHERE client_id=$1 AND NOT maintenance_mode`, id).Scan(&hash) != nil || subtle.ConstantTimeCompare([]byte(hash), []byte(digest(secret))) != 1 {
		w.Header().Set("WWW-Authenticate", "Basic")
		fail(w, 401, "invalid_client")
		return
	}
	tx, e := p.Pool.Begin(ctx)
	if e != nil {
		fail(w, 500, "server_error")
		return
	}
	defer tx.Rollback(ctx)
	var sid, uid uuid.UUID
	var scope, nonce string
	switch f.Get("grant_type") {
	case "authorization_code":
		v := f.Get("code_verifier")
		if !verifier.MatchString(v) {
			fail(w, 400, "invalid_grant")
			return
		}
		e = tx.QueryRow(ctx, `DELETE FROM oauth_authorization_codes WHERE code=$1 AND client_id=$2 AND redirect_uri=$3 AND code_challenge=$4 AND expires_at>now() RETURNING sid,user_id,scope,nonce`, digest(f.Get("code")), id, f.Get("redirect_uri"), challenge(v)).Scan(&sid, &uid, &scope, &nonce)
	case "refresh_token":
		e = tx.QueryRow(ctx, `UPDATE oauth_refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND client_id=$2 AND expires_at>now() AND revoked_at IS NULL RETURNING sid,user_id,scope`, digest(f.Get("refresh_token")), id).Scan(&sid, &uid, &scope)
	default:
		fail(w, 400, "unsupported_grant_type")
		return
	}
	var email string
	var issued time.Time
	if e != nil || tx.QueryRow(ctx, `SELECT u.email,s.created_at FROM sessions s JOIN users u ON u.id=s.user_id JOIN applications a ON a.org_id=u.org_id WHERE s.id=$1 AND s.user_id=$2 AND s.expires_at>now() AND u.email_verified AND a.client_id=$3 AND (a.login_methods='{}' OR a.login_methods->>s.method='true') AND (NOT a.admins_only_login OR EXISTS(SELECT FROM application_memberships WHERE user_id=u.id AND application_id=a.id AND app_role IN ('admin','platform_admin')))`, sid, uid, id).Scan(&email, &issued) != nil {
		fail(w, 400, "invalid_grant")
		return
	}
	now := time.Now()
	claims := jwt.MapClaims{"sub": uid.String(), "iss": p.cfg.PublicIssuerURL, "aud": id, "iat": now.Unix(), "auth_time": issued.Unix(), "exp": now.Add(5 * time.Minute).Unix(), "sid": sid.String()}
	if nonce != "" {
		claims["nonce"] = nonce
	}
	if slices.Contains(strings.Fields(scope), "email") {
		claims["email"] = email
		claims["email_verified"] = true
	}
	jwtToken := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	jwtToken.Header["kid"] = p.kid
	signed, e := jwtToken.SignedString(p.key)
	if e != nil {
		fail(w, 500, "server_error")
		return
	}
	access := randomToken()
	result := map[string]any{"id_token": signed, "access_token": access, "token_type": "Bearer", "expires_in": 600, "scope": scope}
	_, e = tx.Exec(ctx, `INSERT INTO access_tokens VALUES($1,$2,$3,$4,now()+interval '10 minutes')`, digest(access), sid, id, scope)
	if e == nil && slices.Contains(strings.Fields(scope), "offline_access") {
		refresh := randomToken()
		result["refresh_token"] = refresh
		_, e = tx.Exec(ctx, `INSERT INTO oauth_refresh_tokens(client_id,user_id,token_hash,scope,expires_at,sid) VALUES($1,$2,$3,$4,now()+interval '30 days',$5)`, id, uid, digest(refresh), scope, sid)
	}
	if e == nil {
		_, e = tx.Exec(ctx, `INSERT INTO login_audit(event,subject,client_id) VALUES($1,$2,$3)`, f.Get("grant_type"), uid, id)
	}
	if e != nil || tx.Commit(ctx) != nil {
		fail(w, 500, "server_error")
		return
	}
	writeJSON(w, 200, result)
}
func (p *provider) info(w http.ResponseWriter, r *http.Request) {
	var uid uuid.UUID
	var email, scope, role string
	e := p.Pool.QueryRow(r.Context(), `SELECT u.id,u.email,t.scope,coalesce(m.app_role,'user') FROM access_tokens t JOIN sessions s ON s.id=t.sid JOIN users u ON u.id=s.user_id JOIN applications a ON t.client_id=a.client_id AND a.org_id=u.org_id LEFT JOIN application_memberships m ON m.application_id=a.id AND m.user_id=u.id WHERE t.digest=$1 AND t.expires_at>now() AND s.expires_at>now() AND u.email_verified AND NOT a.maintenance_mode AND (NOT a.admins_only_login OR m.app_role IN ('admin','platform_admin'))`, digest(bearerToken(r))).Scan(&uid, &email, &scope, &role)
	if e != nil {
		w.Header().Set("WWW-Authenticate", "Bearer")
		fail(w, 401, "invalid_token")
		return
	}
	data := map[string]any{"sub": uid.String()}
	if slices.Contains(strings.Fields(scope), "email") {
		data["email"] = email
		data["email_verified"] = true
	}
	if slices.Contains(strings.Fields(scope), "profile") {
		data["role"] = role
	}
	writeJSON(w, 200, data)
}
func (p *provider) app(w http.ResponseWriter, r *http.Request) {
	var name string
	var methods map[string]bool
	var theme map[string]any
	if p.Pool.QueryRow(r.Context(), `SELECT name,login_methods,theme->'login_page' FROM applications WHERE client_id=$1 AND NOT maintenance_mode`, r.URL.Query().Get("client")).Scan(&name, &methods, &theme) != nil {
		fail(w, 404, "unknown_app")
		return
	}
	writeJSON(w, 200, map[string]any{"name": name, "methods": methods, "theme": theme})
}

// Manage per-app roles separately from organization administrator privileges.
func (p *provider) member(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
	if e != nil || !canManageApplications(su.AccountRole) {
		fail(w, 403, "forbidden")
		return
	}
	var input struct {
		App   uuid.UUID
		Email string
		Role  string
	}
	if json.NewDecoder(r.Body).Decode(&input) != nil || !isEmailSyntaxOK(input.Email) || !slices.Contains([]string{"admin", "platform_admin", "user"}, input.Role) {
		fail(w, 400, "invalid_member")
		return
	}
	tx, e := p.Pool.Begin(ctx)
	if e != nil {
		fail(w, 500, "unavailable")
		return
	}
	defer tx.Rollback(ctx)
	var uid uuid.UUID
	e = tx.QueryRow(ctx, `INSERT INTO users(org_id,email) VALUES($1,$2) ON CONFLICT(org_id,email) DO UPDATE SET email=users.email RETURNING id`, su.OrgID, strings.ToLower(input.Email)).Scan(&uid)
	if e != nil {
		fail(w, 500, "unavailable")
		return
	}
	tag, e := tx.Exec(ctx, `INSERT INTO application_memberships(user_id,application_id,app_role)
 SELECT $1,id,$3::app_member_role FROM applications WHERE id=$2 AND org_id=$4 ON CONFLICT(user_id,application_id) DO UPDATE SET app_role=excluded.app_role`, uid, input.App, input.Role, su.OrgID)
	if e != nil || tag.RowsAffected() != 1 || tx.Commit(ctx) != nil {
		fail(w, 400, "invalid_app")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
