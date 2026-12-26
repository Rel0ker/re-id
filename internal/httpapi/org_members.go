package httpapi

import (
	"net/http"
	"strings"

	"re-id/internal/repo"
)

func canListOrgMembers(role string) bool {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "admin", "owner", "platform_admin":
		return true
	default:
		return false
	}
}

func handleOrgMembers(rp *repo.Repo) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		tok := bearerToken(r)
		if tok == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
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
		if !canListOrgMembers(su.AccountRole) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
			return
		}

		members, err := rp.ListOrgMembers(r.Context(), su.OrgID)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}

		list := make([]map[string]any, 0, len(members))
		for _, m := range members {
			list = append(list, map[string]any{
				"user_id":        m.UserID.String(),
				"email":          m.Email,
				"email_verified": m.EmailVerified,
				"account_role":   m.AccountRole,
				"created_at":     m.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
			})
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"ok":       true,
			"members":  list,
			"org_id":   su.OrgID.String(),
			"org_slug": su.OrgSlug,
		})
	}
}
