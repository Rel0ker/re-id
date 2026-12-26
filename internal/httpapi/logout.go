package httpapi

import (
	"log/slog"
	"net/http"

	"re-id/internal/repo"
)

func handleLogout(rp *repo.Repo) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		tok := bearerToken(r)
		if tok != "" {
			if err := rp.RevokeSession(r.Context(), tok); err != nil && err != repo.ErrNotFound {
				slog.Error("session_revoke", "err", err.Error())
			}
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}
