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
	Binding string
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

type factorPolicy struct {
	Admin, TOTP bool
	Keys        int
}

func policy(rp *repo.Repo, r *http.Request, user uuid.UUID) (factorPolicy, error) {
	var p factorPolicy
	err := rp.Pool.QueryRow(r.Context(), `SELECT
  (account_role IN ('owner','admin','platform_admin') OR EXISTS(SELECT 1 FROM application_memberships WHERE user_id=u.id AND app_role IN ('admin','platform_admin'))),
  totp_secret_enc IS NOT NULL, (SELECT count(*) FROM passkeys WHERE user_id=u.id)
  FROM users u WHERE id=$1`, user).Scan(&p.Admin, &p.TOTP, &p.Keys)
	return p, err
}
func (p factorPolicy) passkeyMFA() bool { return p.Admin && p.Keys > 0 }
func needOTP(rp *repo.Repo, r *http.Request, user uuid.UUID, method string) (string, error) {
	pol, e := policy(rp, r, user)
	if e != nil || !(pol.TOTP || pol.passkeyMFA()) {
		return "", e
	}
	return remember(rp, r, action{Kind: "otp", User: user, Method: method})
}
func (p *provider) pendingFactor(r *http.Request) (action, bool) {
	var a action
	token := cookie(r, "reid_otp")
	if token == "" {
		return a, false
	}
	e := p.Pool.QueryRow(r.Context(), `SELECT details FROM login_challenges WHERE digest=$1 AND expires_at>now()`, digest(token)).Scan(&a)
	return a, e == nil && a.Kind == "otp"
}
func (p *provider) factorOptions(w http.ResponseWriter, r *http.Request) {
	a, ok := p.pendingFactor(r)
	if !ok {
		fail(w, 400, "expired")
		return
	}
	pol, e := policy(p.Repo, r, a.User)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	writeJSON(w, 200, map[string]bool{"totp": pol.TOTP, "passkey": pol.passkeyMFA()})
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
	p.activateAccount(w, r, token, int(ttl.Seconds()))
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
func (p *provider) loadKeyUser(r *http.Request, uid uuid.UUID) (keyUser, error) {
	u := keyUser{uid: uid}
	ctx := r.Context()
	err := p.Pool.QueryRow(ctx, `SELECT u.email||' · '||o.slug FROM users u JOIN organizations o ON o.id=u.org_id WHERE u.id=$1 AND u.email_verified`, uid).Scan(&u.name)
	if err != nil {
		return u, err
	}
	rows, err := p.Pool.Query(ctx, `SELECT credential FROM passkeys WHERE user_id=$1`, uid)
	if err != nil {
		return u, err
	}
	defer rows.Close()
	for rows.Next() {
		var key wa.Credential
		if err = rows.Scan(&key); err != nil {
			return u, err
		}
		u.keys = append(u.keys, key)
	}
	return u, rows.Err()
}
func (p *provider) verifyEnrollmentCode(r *http.Request, uid uuid.UUID, code string) bool {
	c, e := otpCipher()
	if e != nil {
		return false
	}
	var encrypted []byte
	if p.Pool.QueryRow(r.Context(), `SELECT totp_secret_enc FROM users WHERE id=$1`, uid).Scan(&encrypted) != nil {
		return false
	}
	secret, e := c.Open(nil, nil, encrypted, uid[:])
	if e != nil {
		return false
	}
	now := time.Now()
	expected, e := totp.GenerateCode(string(secret), now)
	if e != nil || expected != code {
		return false
	}
	tag, e := p.Pool.Exec(r.Context(), `UPDATE users SET totp_step=$2 WHERE id=$1 AND totp_step<$2 AND totp_secret_enc=$3`, uid, now.Unix()/30, encrypted)
	return e == nil && tag.RowsAffected() == 1
}
func (p *provider) takeManagement(r *http.Request, uid uuid.UUID) bool {
	a, ok := p.take(r, "manage_ok")
	return ok && a.User == uid && a.Binding == digest(cookie(r, "reid_session"))
}
func (p *provider) saveCredential(r *http.Request, user keyUser, cred *wa.Credential) bool {
	if cred == nil || cred.Authenticator.CloneWarning {
		return false
	}
	tag, e := p.Pool.Exec(r.Context(), `UPDATE passkeys SET credential=$1 WHERE id=$2 AND user_id=$3`, cred, cred.ID, user.uid)
	return e == nil && tag.RowsAffected() == 1
}
func (p *provider) passkey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	origin, _ := url.Parse(p.cfg.PublicIssuerURL)
	engine, e := wa.New(&wa.Config{RPDisplayName: "ReID", RPID: origin.Hostname(), RPOrigins: []string{browserOrigin(p.cfg, r)}, AuthenticatorSelection: protocol.AuthenticatorSelection{UserVerification: protocol.VerificationRequired}})
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	var user keyUser
	var pol factorPolicy
	var binding string
	kind := r.URL.Query().Get("kind")
	step := r.URL.Query().Get("step")
	switch kind {
	case "register", "manage":
		su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
		if e != nil {
			fail(w, 401, "login_required")
			return
		}
		user, e = p.loadKeyUser(r, su.UserID)
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		pol, e = policy(p.Repo, r, su.UserID)
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		binding = digest(cookie(r, "reid_session"))
		if kind == "manage" && (!pol.Admin || pol.Keys == 0) {
			fail(w, 400, "key_unavailable")
			return
		}
	case "mfa":
		a, ok := p.pendingFactor(r)
		if !ok {
			fail(w, 400, "expired")
			return
		}
		pol, e = policy(p.Repo, r, a.User)
		if e != nil || !pol.passkeyMFA() {
			fail(w, 403, "key_unavailable")
			return
		}
		user, e = p.loadKeyUser(r, a.User)
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		binding = digest(cookie(r, "reid_otp"))
	case "signin":
	default:
		fail(w, 400, "invalid_kind")
		return
	}
	if step == "start" {
		var options any
		var session *wa.SessionData
		if kind == "register" {
			if pol.Admin {
				if pol.Keys > 0 && !p.takeManagement(r, user.uid) {
					fail(w, 403, "key_confirmation_required")
					return
				}
				if pol.Keys == 0 && pol.TOTP {
					var body struct{ Code string }
					if json.NewDecoder(r.Body).Decode(&body) != nil || !p.verifyEnrollmentCode(r, user.uid, body.Code) {
						fail(w, 403, "invalid_code")
						return
					}
				}
			}
			exclusions := make([]protocol.CredentialDescriptor, 0, len(user.keys))
			for _, key := range user.keys {
				exclusions = append(exclusions, key.Descriptor())
			}
			options, session, e = engine.BeginRegistration(user, wa.WithResidentKeyRequirement(protocol.ResidentKeyRequirementRequired), wa.WithExclusions(exclusions))
		} else if kind == "signin" {
			options, session, e = engine.BeginDiscoverableLogin(wa.WithUserVerification(protocol.VerificationRequired))
		} else {
			options, session, e = engine.BeginLogin(user, wa.WithUserVerification(protocol.VerificationRequired))
		}
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		id, err := remember(p.Repo, r, action{Kind: kind, User: user.uid, Session: session, Binding: binding})
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		p.set(w, "reid_"+kind, id, 300)
		writeJSON(w, 200, options)
		return
	}
	if step != "finish" {
		fail(w, 400, "invalid_step")
		return
	}
	a, ok := p.take(r, kind)
	if !ok || a.User != user.uid || a.Session == nil || a.Binding != binding {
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
	if kind == "mfa" || kind == "manage" {
		cred, err := engine.FinishLogin(user, *a.Session, r)
		if err != nil || !p.saveCredential(r, user, cred) {
			fail(w, 403, "invalid_key")
			return
		}
		if kind == "manage" {
			id, err := remember(p.Repo, r, action{Kind: "manage_ok", User: user.uid, Binding: binding})
			if err != nil {
				fail(w, 503, "unavailable")
				return
			}
			p.set(w, "reid_manage_ok", id, 120)
			writeJSON(w, 200, map[string]bool{"ok": true})
			return
		}
		// Consume the exact primary authentication ticket once, only after an
		// assertion bound to that account and that ticket has been verified.
		pending, ok := p.take(r, "otp")
		if !ok || pending.User != user.uid {
			fail(w, 403, "expired")
			return
		}
		p.login(w, r, user.uid, pending.Method, true)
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
	if e != nil || !p.saveCredential(r, user, cred) {
		fail(w, 403, "invalid_key")
		return
	}
	pol, e = policy(p.Repo, r, user.uid)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	// A user-verified passkey already proves possession and local verification.
	// Preserve the existing TOTP requirement on non-admin accounts.
	p.login(w, r, user.uid, "passkeys", pol.Admin)
}
func (p *provider) security(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
	if e != nil {
		fail(w, 401, "login_required")
		return
	}
	pol, e := policy(p.Repo, r, su.UserID)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	if r.Method == "POST" {
		if pol.Admin && pol.Keys > 0 {
			if !pol.TOTP {
				fail(w, 403, "configure_totp_before_removal")
				return
			}
			if !p.takeManagement(r, su.UserID) {
				fail(w, 403, "key_confirmation_required")
				return
			}
		}
		if _, e = p.Pool.Exec(ctx, `DELETE FROM passkeys WHERE user_id=$1`, su.UserID); e != nil {
			fail(w, 503, "unavailable")
			return
		}
		pol.Keys = 0
	}
	writeJSON(w, 200, map[string]any{"enabled": pol.TOTP, "keys": pol.Keys, "admin": pol.Admin, "passkey_mfa": pol.passkeyMFA()})
}
