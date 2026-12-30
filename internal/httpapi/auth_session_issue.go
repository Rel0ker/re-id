package httpapi

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/google/uuid"

	"re-id/internal/config"
	"re-id/internal/repo"
)

func sessionTTL(cfg config.Config) time.Duration {
	s := time.Duration(cfg.SessionTTLHours) * time.Hour
	if cfg.SessionTTLHours <= 0 {
		s = 90 * 24 * time.Hour
	}
	return s
}

func writeNewSessionJSON(w http.ResponseWriter, cfg config.Config, rp *repo.Repo, r *http.Request, email string, userID uuid.UUID) {
	sessTTL := sessionTTL(cfg)
	method := "email_magic_link"
	if r.URL.Path == "/api/v1/auth/password/login" {
		method = "password"
		var verified bool
		if rp.Pool.QueryRow(r.Context(), `SELECT email_verified FROM users WHERE id=$1`, userID).Scan(&verified) != nil || !verified {
			fail(w, 403, "verify_email")
			return
		}
	} else if err := rp.SetEmailVerified(r.Context(), userID); err != nil {
		slog.Error("email_verified_update", "err", err.Error())
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
		return
	}
	ticket, err := needOTP(rp, r, userID, method)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if ticket != "" {
		writeJSON(w, 200, map[string]any{"ok": true, "otp_ticket": ticket})
		return
	}
	plain, err := rp.CreateSession(r.Context(), userID, sessTTL, method)
	if err != nil {
		slog.Error("session_create", "err", err.Error())
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
		return
	}
	su, err := rp.SessionUser(r.Context(), plain)
	orgSlug := ""
	if err == nil {
		orgSlug = su.OrgSlug
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":                 true,
		"email":              email,
		"org_slug":           orgSlug,
		"session_token":      plain,
		"expires_in_seconds": int64(sessTTL.Seconds()),
	})
}
