package httpapi

import (
	"net/http"
	"strings"

	"re-id/internal/repo"
)

func bearerToken(r *http.Request) string {
	h := strings.TrimSpace(r.Header.Get("Authorization"))
	const prefix = "Bearer "
	if len(h) > len(prefix) && strings.EqualFold(h[:len(prefix)], prefix) {
		return strings.TrimSpace(h[len(prefix):])
	}
	return ""
}

func handleMe(rp *repo.Repo) http.HandlerFunc {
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
		memberships, err := rp.MembershipsByEmail(r.Context(), su.Email)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		orgs := make([]map[string]any, 0, len(memberships))
		for _, m := range memberships {
			orgs = append(orgs, map[string]any{
				"org_id":   m.OrgID.String(),
				"org_slug": m.OrgSlug,
				"org_name": m.OrgName,
				"current":  m.OrgID == su.OrgID,
			})
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"ok":            true,
			"email":         su.Email,
			"org_slug":      su.OrgSlug,
			"org_name":      su.OrgName,
			"org_id":        su.OrgID.String(),
			"account_role":  su.AccountRole,
			"organizations": orgs,
		})
	}
}
