package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"re-id/internal/auth"
	"re-id/internal/config"
	"re-id/internal/repo"
)

func handlePasswordLogin(cfg config.Config, rp *repo.Repo) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		var body struct {
			Client   string `json:"client_id"`
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		email := strings.TrimSpace(strings.ToLower(body.Email))
		password := strings.TrimSpace(body.Password)
		if !isEmailSyntaxOK(email) || len(password) < 1 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_credentials"})
			return
		}
		time.Sleep(120 * time.Millisecond)

		accounts, err := rp.UsersByEmailWithPassword(r.Context(), email)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		if len(accounts) == 0 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid_credentials"})
			return
		}
		var matched *repo.PasswordAccount
		matchedCount := 0
		for i := range accounts {
			if strings.TrimSpace(accounts[i].PasswordHash) == "" {
				continue
			}
			if body.Client != "" {
				var ok bool
				if rp.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT FROM applications a JOIN users u ON a.org_id=u.org_id WHERE u.id=$1 AND a.client_id=$2)`, accounts[i].UserID, body.Client).Scan(&ok) != nil || !ok {
					continue
				}
			}
			if auth.VerifyPassword(accounts[i].PasswordHash, password) {
				matched = &accounts[i]
				matchedCount++
			}
		}
		if matchedCount == 0 || matched == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid_credentials"})
			return
		}
		if matchedCount > 1 {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "choose_org_required"})
			return
		}
		writeNewSessionJSON(w, cfg, rp, r, email, matched.UserID)
	}
}
