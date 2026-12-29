package httpapi

import (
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
	"re-id/internal/repo"
)

func handleEmailSend(cfg config.Config, rp *repo.Repo) http.HandlerFunc {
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
			Email      string `json:"email"`
			Client     string `json:"client_id"`
			Continue   string `json:"continuation"`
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

		addr := strings.TrimSpace(strings.ToLower(body.Email))
		if !isEmailSyntaxOK(addr) {
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}

		orgHint := ""
		flowHash := ""
		if body.Client != "" {
			q, ok := decodeContinuation(body.Continue)
			if !ok || q.Get("client_id") != body.Client {
				fail(w, 400, "login_flow_missing")
				return
			}
			flowHash = digest(body.Continue)
			if err := rp.Pool.QueryRow(r.Context(), `SELECT org_id::text FROM applications WHERE client_id=$1 AND $3=ANY(redirect_uris) AND NOT maintenance_mode AND (NOT admins_only_login OR EXISTS(SELECT FROM application_memberships m JOIN users u ON u.id=m.user_id WHERE m.application_id=applications.id AND m.app_role IN ('admin','platform_admin') AND u.email=$2)) AND (login_methods='{}' OR login_methods->>'email_magic_link'='true')`, body.Client, addr, q.Get("redirect_uri")).Scan(&orgHint); err != nil {
				fail(w, 400, "invalid_client")
				return
			}
		} else {
			memberships, err := rp.MembershipsByEmail(r.Context(), addr)
			if err != nil {
				slog.Error("memberships_by_email", "err", err.Error())
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
				return
			}
			if len(memberships) == 0 {
				writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
				return
			}

			if len(memberships) == 1 {
				orgHint = memberships[0].OrgID.String()
			}

		}
		ttl := time.Duration(cfg.Mail.MagicTTLMinutes) * time.Minute
		if ttl <= 0 {
			ttl = 15 * time.Minute
		}

		tok, err := auth.SignAppEmailLoginToken([]byte(secret), addr, orgHint, body.Client, flowHash, ttl)
		if err != nil {
			slog.Error("email_token_sign", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		base := strings.TrimRight(strings.TrimSpace(cfg.Mail.PublicWebURL), "/")
		if base == "" {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "mail_public_web_url_missing"})
			return
		}
		magicURL := base + "/verify-email?token=" + url.QueryEscape(tok)

		if cfg.Mail.DebugLogLink || cfg.Mail.Provider == "console" {
			slog.Info("mail_magic_link", "url", magicURL, "to", addr)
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
			if err := mail.SendMagicLinkHTML(cfg.Mail, addr, magicURL); err != nil {
				slog.Error("smtp_send", "err", err.Error())
				writeJSON(w, http.StatusBadGateway, map[string]string{"error": "mail_delivery_failed"})
				return
			}
			slog.Info("smtp_mail_accepted_by_server", "to", addr, "from", cfg.Mail.FromAddress, "event", "email_send")
		default:
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unknown_mail_provider"})
			return
		}

		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

func handleEmailVerify(cfg config.Config, rp *repo.Repo) http.HandlerFunc {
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
			Token    string `json:"token"`
			Continue string `json:"continuation"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		token := strings.TrimSpace(body.Token)
		if token == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "token_missing"})
			return
		}

		claims, err := auth.VerifyAppEmailLoginToken([]byte(secret), token)
		if err != nil {
			if err == auth.ErrExpiredToken {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "token_expired"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_token"})
			return
		}

		email, orgIDStr := claims.E, claims.O
		if claims.Client != "" {
			q, ok := decodeContinuation(body.Continue)
			if !ok || q.Get("client_id") != claims.Client || digest(body.Continue) != claims.Flow {
				fail(w, 400, "login_flow_missing")
				return
			}
			var valid bool
			if err := rp.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT FROM applications WHERE client_id=$1 AND org_id::text=$2 AND $3=ANY(redirect_uris) AND NOT maintenance_mode AND (login_methods='{}' OR login_methods->>'email_magic_link'='true') AND (NOT admins_only_login OR EXISTS(SELECT FROM application_memberships m JOIN users u ON u.id=m.user_id WHERE m.application_id=applications.id AND m.app_role IN ('admin','platform_admin') AND u.email=$4)))`, claims.Client, orgIDStr, q.Get("redirect_uri"), email).Scan(&valid); err != nil || !valid {
				fail(w, 400, "invalid_client")
				return
			}
		}

		if !once(rp, r, token) {
			fail(w, 400, "invalid_token")
			return
		}
		if orgIDStr != "" {
			orgID, err := uuid.Parse(orgIDStr)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_token"})
				return
			}
			userID, _, err := rp.UserByOrgEmail(r.Context(), orgID, email)
			if err == repo.ErrNotFound {
				err = rp.Pool.QueryRow(r.Context(), `INSERT INTO users(org_id,email,email_verified) VALUES($1,$2,true) RETURNING id`, orgID, email).Scan(&userID)
			}
			if err != nil {
				if err == repo.ErrNotFound {
					writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unknown_user"})
					return
				}
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
				return
			}
			if claims.Client != "" {
				w.Header().Set("X-ReID-Client", claims.Client)
			}
			writeNewSessionJSON(w, cfg, rp, r, email, userID)
			return
		}

		memberships, err := rp.MembershipsByEmail(r.Context(), email)
		if err != nil {
			slog.Error("memberships_by_email", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		if len(memberships) == 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unknown_user"})
			return
		}
		if len(memberships) == 1 {
			writeNewSessionJSON(w, cfg, rp, r, email, memberships[0].UserID)
			return
		}

		magicTTL := time.Duration(cfg.Mail.MagicTTLMinutes) * time.Minute
		if magicTTL <= 0 {
			magicTTL = 15 * time.Minute
		}
		choiceTok, err := auth.SignOrgChoiceToken([]byte(secret), email, magicTTL)
		if err != nil {
			slog.Error("org_choice_token_sign", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		orgs := make([]map[string]any, 0, len(memberships))
		for _, m := range memberships {
			orgs = append(orgs, map[string]any{
				"org_id":   m.OrgID.String(),
				"org_slug": m.OrgSlug,
				"org_name": m.OrgName,
			})
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"ok":                        true,
			"choose_organization":       true,
			"email":                     email,
			"organizations":             orgs,
			"choice_token":              choiceTok,
			"choice_expires_in_seconds": int64(magicTTL.Seconds()),
		})
	}
}

func isEmailSyntaxOK(email string) bool {
	if strings.ContainsAny(email, "\r\n\t ,;<>") || strings.Count(email, "@") != 1 || len(email) < 3 || len(email) > 320 {
		return false
	}
	at := strings.LastIndexByte(email, '@')
	if at <= 0 || at == len(email)-1 {
		return false
	}
	local := email[:at]
	domain := email[at+1:]
	if len(local) == 0 || len(domain) < 3 || !strings.Contains(domain, ".") {
		return false
	}
	for _, ch := range email {
		if ch > 127 {
			return false
		}
	}
	return true
}
