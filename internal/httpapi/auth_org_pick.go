package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"re-id/internal/auth"
	"re-id/internal/config"
	"re-id/internal/repo"
)

func handleChooseOrg(cfg config.Config, rp *repo.Repo) http.HandlerFunc {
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
			ChoiceToken string `json:"choice_token"`
			OrgID       string `json:"org_id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		choiceTok := strings.TrimSpace(body.ChoiceToken)
		if choiceTok == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "choice_token_missing"})
			return
		}
		orgRaw := strings.TrimSpace(body.OrgID)
		orgUUID, err := uuid.Parse(orgRaw)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_org_id"})
			return
		}

		email, err := auth.VerifyOrgChoiceToken([]byte(secret), choiceTok)
		if err != nil {
			if err == auth.ErrExpiredToken {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "choice_token_expired"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_choice_token"})
			return
		}

		userID, _, err := rp.UserByOrgEmail(r.Context(), orgUUID, email)
		if err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "org_not_allowed"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		writeNewSessionJSON(w, cfg, rp, r, email, userID)
	}
}

func handleSwitchOrg(cfg config.Config, rp *repo.Repo) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		tok := bearerToken(r)
		if tok == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}

		var body struct {
			OrgID string `json:"org_id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		targetOrg, err := uuid.Parse(strings.TrimSpace(body.OrgID))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_org_id"})
			return
		}

		su, err := rp.SessionUser(r.Context(), tok)
		if err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		if su.OrgID == targetOrg {
			writeJSON(w, http.StatusOK, map[string]any{
				"ok":             true,
				"already_active": true,
				"email":          su.Email,
				"org_slug":       su.OrgSlug,
			})
			return
		}

		userID, _, err := rp.UserByOrgEmail(r.Context(), targetOrg, su.Email)
		if err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "org_not_member"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		sessTTL := sessionTTL(cfg)
		if err := rp.SetEmailVerified(r.Context(), userID); err != nil {
			slog.Error("email_verified_update", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		if err := rp.RevokeSession(r.Context(), tok); err != nil && err != repo.ErrNotFound {
			slog.Error("session_revoke", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		plain, err := rp.CreateSession(r.Context(), userID, sessTTL)
		if err != nil {
			slog.Error("session_create", "err", err.Error())
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		newSu, err := rp.SessionUser(r.Context(), plain)
		orgSlug := ""
		if err == nil {
			orgSlug = newSu.OrgSlug
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"ok":                 true,
			"email":              strings.ToLower(strings.TrimSpace(su.Email)),
			"org_slug":           orgSlug,
			"session_token":      plain,
			"expires_in_seconds": int64(sessTTL.Seconds()),
		})
	}
}
