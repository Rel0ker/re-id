package httpapi

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	wa "github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"
	"re-id/internal/repo"
)

type action struct {
	Kind    string
	User    uuid.UUID
	Method  string
	Secret  []byte
	Session *wa.SessionData
}

func remember(rp *repo.Repo, r *http.Request, a action) (string, error) {
	id := randomToken()
	_, err := rp.Pool.Exec(r.Context(), `INSERT INTO login_challenges VALUES ($1,$2,now()+interval '5 minutes')`, digest(id), a)
	return id, err
}
func (p *provider) take(r *http.Request, kind string) (action, bool) {
	var a action
	e := p.Pool.QueryRow(r.Context(), `DELETE FROM login_challenges WHERE digest=$1 AND expires_at>now() RETURNING details`, digest(cookie(r, "reid_"+kind))).Scan(&a)
	return a, e == nil && a.Kind == kind
}
func needOTP(rp *repo.Repo, r *http.Request, user uuid.UUID, method string) (string, error) {
	var enabled bool
	e := rp.Pool.QueryRow(r.Context(), `SELECT totp_secret_enc IS NOT NULL FROM users WHERE id=$1`, user).Scan(&enabled)
	if e != nil || !enabled {
		return "", e
	}
	return remember(rp, r, action{Kind: "otp", User: user, Method: method})
}
func (p *provider) login(w http.ResponseWriter, r *http.Request, user uuid.UUID, method string, checked bool) {
	if !checked {
		id, e := needOTP(p.Repo, r, user, method)
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		if id != "" {
			p.set(w, "reid_otp", id, 300)
			writeJSON(w, 200, map[string]bool{"otp": true})
			return
		}
	}
	ttl := sessionTTL(p.cfg)
	token, e := p.CreateSession(r.Context(), user, ttl, method)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	p.set(w, "reid_session", token, int(ttl.Seconds()))
	p.set(w, "reid_otp", "", -1)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
func otpCipher() (cipher.AEAD, error) {
	key, e := hex.DecodeString(os.Getenv("MFA_KEY"))
	if e != nil || len(key) != 32 {
		return nil, errors.New("invalid MFA_KEY")
	}
	block, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	return cipher.NewGCMWithRandomNonce(block)
}
func (p *provider) factor(w http.ResponseWriter, r *http.Request) {
	var body struct{ Op, Code string }
	if json.NewDecoder(r.Body).Decode(&body) != nil {
		fail(w, 400, "bad_request")
		return
	}
	ctx := r.Context()
	su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
	if body.Op != "verify" && e != nil {
		fail(w, 401, "login_required")
		return
	}
	c, e := otpCipher()
	if e != nil {
		fail(w, 503, "mfa_unconfigured")
		return
	}
	var encrypted []byte
	if body.Op == "begin" {
		key, e := totp.Generate(totp.GenerateOpts{Issuer: "ReID", AccountName: su.Email})
		if e != nil {
			fail(w, 500, "generator")
			return
		}
		encrypted = c.Seal(nil, nil, []byte(key.Secret()), su.UserID[:])
		id, e := remember(p.Repo, r, action{Kind: "enroll", User: su.UserID, Secret: encrypted})
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		p.set(w, "reid_enroll", id, 300)
		writeJSON(w, 200, map[string]string{"secret": key.Secret()})
		return
	}
	var a action
	uid := su.UserID
	if body.Op == "enable" {
		pending, ok := p.take(r, "enroll")
		if !ok || pending.User != uid {
			fail(w, 400, "expired")
			return
		}
		encrypted = pending.Secret
	} else {
		if body.Op == "verify" {
			var ok bool
			a, ok = p.take(r, "otp")
			if !ok {
				fail(w, 400, "expired")
				return
			}
			uid = a.User
		} else if body.Op != "disable" {
			fail(w, 400, "unsupported")
			return
		}
		if p.Pool.QueryRow(ctx, `SELECT totp_secret_enc FROM users WHERE id=$1`, uid).Scan(&encrypted) != nil {
			fail(w, 400, "failed")
			return
		}
	}
	secret, e := c.Open(nil, nil, encrypted, uid[:])
	now := time.Now()
	code, err := totp.GenerateCode(string(secret), now)
	if e != nil || err != nil || code != body.Code {
		fail(w, 403, "invalid_code")
		return
	}
	query := `UPDATE users SET totp_step=$2 WHERE id=$1 AND totp_step<$2 AND totp_secret_enc=$3`
	if body.Op == "enable" {
		query = `UPDATE users SET totp_step=$2,totp_secret_enc=$3 WHERE id=$1 AND totp_secret_enc IS NULL`
	}
	if body.Op == "disable" {
		query = `UPDATE users SET totp_step=-1,totp_secret_enc=NULL WHERE id=$1 AND totp_step<$2 AND totp_secret_enc=$3`
	}
	tx, e := p.Pool.Begin(ctx)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	defer tx.Rollback(ctx)
	tag, e := tx.Exec(ctx, query, uid, now.Unix()/30, encrypted)
	if e != nil || tag.RowsAffected() != 1 {
		fail(w, 403, "used_code")
		return
	}
	if body.Op != "verify" {
		_, e = tx.Exec(ctx, `DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2`, uid, digest(cookie(r, "reid_session")))
	}
	if e != nil || tx.Commit(ctx) != nil {
		fail(w, 503, "unavailable")
		return
	}
	if body.Op == "verify" {
		p.login(w, r, uid, a.Method, true)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type keyUser struct {
	uid  uuid.UUID
	name string
	keys []wa.Credential
}

func (u keyUser) WebAuthnID() []byte                   { return u.uid[:] }
func (u keyUser) WebAuthnName() string                 { return u.name }
func (u keyUser) WebAuthnDisplayName() string          { return u.name }
func (u keyUser) WebAuthnCredentials() []wa.Credential { return u.keys }
func (p *provider) passkey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	origin, _ := url.Parse(p.cfg.PublicIssuerURL)
	engine, e := wa.New(&wa.Config{RPDisplayName: "ReID", RPID: origin.Hostname(), RPOrigins: []string{origin.String()}, AuthenticatorSelection: protocol.AuthenticatorSelection{UserVerification: protocol.VerificationRequired}})
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	var user keyUser
	kind := r.URL.Query().Get("kind")
	if kind == "register" {
		su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
		if e != nil {
			fail(w, 401, "login_required")
			return
		}
		user = keyUser{uid: su.UserID, name: su.Email + " · " + su.OrgSlug}
	} else if kind != "signin" {
		fail(w, 400, "invalid_kind")
		return
	}
	if r.URL.Query().Get("step") == "start" {
		var options any
		var session *wa.SessionData
		if kind == "register" {
			options, session, e = engine.BeginRegistration(user, wa.WithResidentKeyRequirement(protocol.ResidentKeyRequirementRequired))
		} else {
			options, session, e = engine.BeginDiscoverableLogin()
		}
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		id, err := remember(p.Repo, r, action{Kind: kind, User: user.uid, Session: session})
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		p.set(w, "reid_"+kind, id, 300)
		writeJSON(w, 200, options)
		return
	}
	a, ok := p.take(r, kind)
	if !ok || a.User != user.uid || a.Session == nil {
		fail(w, 403, "expired")
		return
	}
	if kind == "register" {
		cred, e := engine.FinishRegistration(user, *a.Session, r)
		if e != nil {
			fail(w, 403, "invalid_key")
			return
		}
		_, e = p.Pool.Exec(ctx, `INSERT INTO passkeys(id,user_id,credential) VALUES($1,$2,$3)`, cred.ID, user.uid, cred)
		if e != nil {
			fail(w, 409, "cannot_save_key")
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	_, cred, e := engine.FinishPasskeyLogin(func(id, handle []byte) (wa.User, error) {
		uid, e := uuid.FromBytes(handle)
		if e != nil {
			return nil, e
		}
		var key wa.Credential
		user.uid = uid
		e = p.Pool.QueryRow(ctx, `SELECT k.credential,u.email FROM passkeys k JOIN users u ON u.id=k.user_id WHERE k.id=$1 AND k.user_id=$2 AND u.email_verified`, id, uid).Scan(&key, &user.name)
		user.keys = []wa.Credential{key}
		return user, e
	}, *a.Session, r)
	if e != nil || cred.Authenticator.CloneWarning {
		fail(w, 403, "invalid_key")
		return
	}
	tag, e := p.Pool.Exec(ctx, `UPDATE passkeys SET credential=$1 WHERE id=$2 AND user_id=$3`, cred, cred.ID, user.uid)
	if e != nil || tag.RowsAffected() != 1 {
		fail(w, 403, "invalid_key")
		return
	}
	p.login(w, r, user.uid, "passkeys", false)
}

func (p *provider) security(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
	if e != nil {
		fail(w, 401, "login_required")
		return
	}
	if r.Method == "POST" {
		if _, e = p.Pool.Exec(ctx, `DELETE FROM passkeys WHERE user_id=$1`, su.UserID); e != nil {
			fail(w, 503, "unavailable")
			return
		}
	}
	var count int
	var enabled bool
	if p.Pool.QueryRow(ctx, `SELECT totp_secret_enc IS NOT NULL,(SELECT count(*) FROM passkeys WHERE user_id=$1) FROM users WHERE id=$1`, su.UserID).Scan(&enabled, &count) != nil {
		fail(w, 503, "unavailable")
		return
	}
	writeJSON(w, 200, map[string]any{"enabled": enabled, "keys": count})
}
