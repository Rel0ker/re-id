package httpapi

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/fxamacker/cbor/v2"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"re-id/internal/auth"
	"re-id/internal/config"
	"re-id/internal/db"
	"re-id/internal/repo"
)

func TestAdminPasskeyMFA(t *testing.T) {
	dsn := os.Getenv("REID_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	t.Setenv("OIDC_KEY_FILE", "")
	ctx := t.Context()
	pool, err := db.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if err = db.ApplyMigrations(ctx, pool, "../../migrations"); err != nil {
		t.Fatal(err)
	}
	rp := &repo.Repo{Pool: pool}
	email := strings.ToLower(randomToken()) + "@example.org"
	hash, err := auth.HashPassword("test-password")
	if err != nil {
		t.Fatal(err)
	}
	org, uid, err := rp.CreateOrgAndAdmin(ctx, "QA", uuid.NewString(), email, hash)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(ctx, "DELETE FROM organizations WHERE id=$1", org)
	if err = rp.SetEmailVerified(ctx, uid); err != nil {
		t.Fatal(err)
	}
	// Generate a test ES256 credential and sign real WebAuthn assertions.
	private, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	public, err := cbor.Marshal(map[int]any{1: 2, 3: -7, -1: 1, -2: private.X.FillBytes(make([]byte, 32)), -3: private.Y.FillBytes(make([]byte, 32))})
	if err != nil {
		t.Fatal(err)
	}
	keyID := []byte(randomToken())

	cfg := config.Config{AllowLocalDev: true, PublicIssuerURL: "http://localhost:3000", AuthEmailSecret: randomToken()}
	router := chi.NewRouter()
	Mount(router, cfg, rp)
	jar := map[string]string{}
	call := func(method, path string, data any, want int) map[string]any {
		t.Helper()
		buf, _ := json.Marshal(data)
		req := httptest.NewRequest(method, path, bytes.NewReader(buf))
		req.Header.Set("Origin", cfg.PublicIssuerURL)
		req.Header.Set("Content-Type", "application/json")
		for k, v := range jar {
			if v != "" {
				req.AddCookie(&http.Cookie{Name: k, Value: v})
			}
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s got %d want %d: %s", path, w.Code, want, w.Body.String())
		}
		for _, c := range w.Result().Cookies() {
			if c.MaxAge < 0 {
				delete(jar, c.Name)
			} else {
				jar[c.Name] = c.Value
			}
		}
		var out map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return out
	}
	post := func(path string, data any, want int) map[string]any { return call("POST", path, data, want) }
	// First sign in before enrollment. Register a real none-attestation test
	// credential, then require it at the next password login.
	initial := post("/api/v1/auth/password/login", map[string]string{"email": email, "password": "test-password"}, 200)
	jar["reid_session"] = initial["session_token"].(string)
	creation := post("/oauth/passkey?kind=register&step=start", nil, 200)
	challenge := creation["publicKey"].(map[string]any)["challenge"].(string)
	clientData, _ := json.Marshal(map[string]any{"type": "webauthn.create", "challenge": challenge, "origin": cfg.PublicIssuerURL, "crossOrigin": false})
	rpHash := sha256.Sum256([]byte("localhost"))
	ad := append([]byte{}, rpHash[:]...)
	ad = append(ad, 0x45)
	ad = binary.BigEndian.AppendUint32(ad, 0)
	ad = append(ad, make([]byte, 16)...)
	ad = binary.BigEndian.AppendUint16(ad, uint16(len(keyID)))
	ad = append(ad, keyID...)
	ad = append(ad, public...)
	att, err := cbor.Marshal(map[string]any{"fmt": "none", "attStmt": map[string]any{}, "authData": ad})
	if err != nil {
		t.Fatal(err)
	}
	post("/oauth/passkey?kind=register&step=finish", map[string]any{"id": raw.EncodeToString(keyID), "rawId": raw.EncodeToString(keyID), "type": "public-key", "response": map[string]any{"clientDataJSON": raw.EncodeToString(clientData), "attestationObject": raw.EncodeToString(att), "transports": []string{"internal"}}, "clientExtensionResults": map[string]any{}}, 200)
	delete(jar, "reid_session")

	login := func() {
		out := post("/api/v1/auth/password/login", map[string]string{"email": email, "password": "test-password"}, 200)
		if out["session_token"] != nil {
			t.Fatal("password bypassed passkey MFA")
		}
		jar["reid_otp"] = out["otp_ticket"].(string)
	}
	assertion := func(opts map[string]any, flags byte, count uint32) map[string]any {
		t.Helper()
		challenge := opts["publicKey"].(map[string]any)["challenge"].(string)
		clientData, _ := json.Marshal(map[string]any{"type": "webauthn.get", "challenge": challenge, "origin": cfg.PublicIssuerURL, "crossOrigin": false})
		rpHash := sha256.Sum256([]byte("localhost"))
		ad := append([]byte{}, rpHash[:]...)
		ad = append(ad, flags)
		ad = binary.BigEndian.AppendUint32(ad, count)
		cdHash := sha256.Sum256(clientData)
		signed := sha256.Sum256(append(append([]byte{}, ad...), cdHash[:]...))
		signature, err := ecdsa.SignASN1(rand.Reader, private, signed[:])
		if err != nil {
			t.Fatal(err)
		}
		return map[string]any{"id": raw.EncodeToString(keyID), "rawId": raw.EncodeToString(keyID), "type": "public-key", "response": map[string]string{"clientDataJSON": raw.EncodeToString(clientData), "authenticatorData": raw.EncodeToString(ad), "signature": raw.EncodeToString(signature), "userHandle": raw.EncodeToString(uid[:])}}
	}
	login()
	options := call("GET", "/oauth/factor/options", nil, 200)
	if options["passkey"] != true || options["totp"] != false {
		t.Fatalf("incorrect factor options: %v", options)
	}
	begin := "/oauth/passkey?kind=mfa&step=start"
	finish := "/oauth/passkey?kind=mfa&step=finish"
	opts := post(begin, nil, 200)
	pk := opts["publicKey"].(map[string]any)
	if pk["userVerification"] != "required" {
		t.Fatal("user verification not required")
	}
	list := pk["allowCredentials"].([]any)
	if len(list) != 1 || list[0].(map[string]any)["id"] != raw.EncodeToString(keyID) {
		t.Fatal("challenge not bound to account")
	}
	post(finish, assertion(opts, 0x01, 1), 403) // no verified user
	if jar["reid_session"] != "" {
		t.Fatal("unverified assertion issued a session")
	}
	opts = post(begin, nil, 200)
	good := assertion(opts, 0x05, 1)
	// A different primary authentication ticket cannot reuse the assertion challenge.
	login()
	post(finish, good, 403)
	opts = post(begin, nil, 200)
	good = assertion(opts, 0x05, 1)
	post(finish, good, 200)
	if jar["reid_session"] == "" || jar["reid_otp"] != "" {
		t.Fatal("passkey did not complete password login")
	}
	su, err := rp.SessionUser(ctx, jar["reid_session"])
	if err != nil || su.UserID != uid {
		t.Fatal("wrong session account")
	}
	post(finish, good, 400)
	// A key already registered for an admin cannot be replaced silently.
	post("/oauth/passkey?kind=register&step=start", nil, 403)
	post("/oauth/security", nil, 403)
	// Direct user-verified sign-in must not prompt for TOTP even if enabled.
	if _, err = pool.Exec(ctx, `UPDATE users SET totp_secret_enc=$2 WHERE id=$1`, uid, []byte("test-policy-only")); err != nil {
		t.Fatal(err)
	}
	delete(jar, "reid_session")
	opts = post("/oauth/passkey?kind=signin&step=start", nil, 200)
	result := post("/oauth/passkey?kind=signin&step=finish", assertion(opts, 0x05, 2), 200)
	if result["ok"] != true || result["otp"] == true || jar["reid_session"] == "" {
		t.Fatal("admin direct passkey incorrectly requests TOTP")
	}
}
