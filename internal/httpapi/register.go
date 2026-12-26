package httpapi

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"

	"re-id/internal/auth"
	"re-id/internal/config"
	"re-id/internal/mail"
	"re-id/internal/orgslug"
	"re-id/internal/repo"
)

func handleRegister(cfg config.Config, rp *repo.Repo) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		secret := strings.TrimSpace(cfg.AuthEmailSecret)
		if len(secret) < 16 {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "auth_email_secret_missing"})
			return
		}

		var body struct {
			OrgName    string `json:"org_name"`
			Email      string `json:"email"`
			Password   string `json:"password"`
			SmartToken string `json:"smart_token"`
			CaptchaTok string `json:"captcha_token"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}

		if !checkSmartCaptcha(w, r, cfg, body.SmartToken, body.CaptchaTok) {
			return
		}

		orgName := strings.TrimSpace(body.OrgName)
		email := strings.TrimSpace(strings.ToLower(body.Email))

		if len(orgName) < 2 || len(orgName) > 200 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_org_name"})
			return
		}
		if !isEmailSyntaxOK(email) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_email"})
			return
		}
		password := strings.TrimSpace(body.Password)
		if len(password) < 8 || len(password) > 128 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_password"})
			return
		}
		passwordHash, err := auth.HashPassword(password)
		if err != nil {
			slog.Error("password_hash", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		base := orgslug.BaseFromName(orgName)
		const maxAttempts = 64
		var orgID uuid.UUID
		var slug string
		for range maxAttempts {
			var rb [2]byte
			if _, err := rand.Read(rb[:]); err != nil {
				slog.Error("register_rand", "err", err.Error())
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
				return
			}
			n := binary.BigEndian.Uint16(rb[:])
			candidate := orgslug.WithDigitSuffix(base, n)
			if !orgslug.Valid(candidate) {
				continue
			}
			oid, _, err := rp.CreateOrgAndAdmin(r.Context(), orgName, candidate, email, passwordHash)
			if err == nil {
				orgID = oid
				slug = candidate
				break
			}
			if err != repo.ErrDuplicateSlug {
				slog.Error("register_org", "err", err.Error())
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
				return
			}
		}
		if slug == "" {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "slug_generation_failed"})
			return
		}

		ttl := time.Duration(cfg.Mail.MagicTTLMinutes) * time.Minute
		if ttl <= 0 {
			ttl = 15 * time.Minute
		}

		tok, err := auth.SignEmailLoginToken([]byte(secret), email, orgID.String(), ttl)
		if err != nil {
			slog.Error("email_token_sign", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		baseWeb := strings.TrimRight(strings.TrimSpace(cfg.Mail.PublicWebURL), "/")
		if baseWeb == "" {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "mail_public_web_url_missing"})
			return
		}
		magicURL := baseWeb + "/verify-email?token=" + url.QueryEscape(tok)

		if cfg.Mail.DebugLogLink || cfg.Mail.Provider == "console" {
			slog.Info("mail_magic_link", "url", magicURL, "to", email, "event", "register")
		}

		switch cfg.Mail.Provider {
		case "noop":
		case "console":
		case "smtp":
			if cfg.Mail.SMTPHost == "" || cfg.Mail.FromAddress == "" {
				slog.Error("smtp_not_configured")
				writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "smtp_not_configured"})
				return
			}
			if err := mail.SendMagicLinkHTML(cfg.Mail, email, magicURL); err != nil {
				slog.Error("smtp_send", "err", err.Error())
				writeJSON(w, http.StatusBadGateway, map[string]string{"error": "mail_delivery_failed"})
				return
			}
			slog.Info("smtp_mail_accepted_by_server", "to", email, "from", cfg.Mail.FromAddress, "event", "register")
		default:
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unknown_mail_provider"})
			return
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"ok":       true,
			"org_slug": slug,
		})
	}
}
