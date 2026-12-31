package httpapi

import (
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

const folioPath = "/oauth/folio-accounts"
const folioClient = "rid_563479f5a0bd448ca679129654d9fb33"

type folioIndex struct {
	jwt.RegisteredClaims
	Hashes []string `json:"hashes"`
}

// Only the read-only index crosses sites. It cannot authorize a session.
func (p *provider) saveFolioIndex(w http.ResponseWriter, tokens []string) {
	if p.key == nil {
		return
	}
	c := &http.Cookie{Name: "__Secure-folio_index", Path: folioPath, MaxAge: -1,
		Secure: true, HttpOnly: true, SameSite: http.SameSiteNoneMode}
	if len(tokens) > 0 {
		claims := folioIndex{}
		claims.Audience = jwt.ClaimStrings{folioPath}
		claims.ExpiresAt = jwt.NewNumericDate(time.Now().Add(accountMaxAge * time.Second))
		for _, token := range tokens {
			claims.Hashes = append(claims.Hashes, digest(token))
		}
		if value, err := jwt.NewWithClaims(jwt.SigningMethodRS256, claims).SignedString(p.key); err == nil {
			c.Value, c.MaxAge = value, accountMaxAge
		}
	}
	http.SetCookie(w, c)
}

func (p *provider) folioAccounts(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Sec-Fetch-Site") != "same-origin" || r.Header.Get("X-Folio-Widget") != "1" {
		fail(w, 403, "invalid_widget")
		return
	}
	var claims folioIndex
	_, err := jwt.ParseWithClaims(cookie(r, "__Secure-folio_index"), &claims, func(*jwt.Token) (any, error) {
		return &p.key.PublicKey, nil
	}, jwt.WithValidMethods([]string{"RS256"}), jwt.WithAudience(folioPath), jwt.WithExpirationRequired())
	if err != nil || len(claims.Hashes) == 0 || len(claims.Hashes) > accountLimit {
		writeJSON(w, 200, []string{})
		return
	}
	var org, app uuid.UUID
	var admin bool
	var methods map[string]bool
	err = p.Pool.QueryRow(r.Context(), "SELECT org_id,id,admins_only_login,login_methods FROM applications WHERE client_id=$1 AND NOT maintenance_mode", folioClient).Scan(&org, &app, &admin, &methods)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	out := []map[string]string{}
	for _, a := range p.lookupAccounts(r, org, app, admin, methods, claims.Hashes, nil) {
		out = append(out, map[string]string{"id": a.SID.String(), "email": a.Email, "detail": a.Org})
	}
	writeJSON(w, 200, out)
}
