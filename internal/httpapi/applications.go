package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"re-id/internal/repo"
)

func canManageApplications(role string) bool {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "admin", "owner", "platform_admin":
		return true
	default:
		return false
	}
}

func handleListApplications(rp *repo.Repo) http.HandlerFunc {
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
		if !canManageApplications(su.AccountRole) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
			return
		}
		apps, err := rp.ListApplicationsByOrg(r.Context(), su.OrgID)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		out := make([]map[string]any, 0, len(apps))
		for _, a := range apps {
			out = append(out, map[string]any{
				"id":                        a.ID.String(),
				"org_id":                    a.OrgID.String(),
				"name":                      a.Name,
				"client_id":                 a.ClientID,
				"redirect_uris":             a.RedirectURIs,
				"post_logout_redirect_uris": a.PostLogoutRedirectURIs,
				"maintenance_mode":          a.MaintenanceMode,
				"maintenance_html":          a.MaintenanceHTML,
				"admins_only_login":         a.AdminsOnlyLogin,
				"login_methods":             a.LoginMethods,
				"theme":                     a.Theme,
				"risk_policy":               a.RiskPolicy,
				"created_at":                a.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
				"updated_at":                a.UpdatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":           true,
			"applications": out,
		})
	}
}

func handleCreateApplication(rp *repo.Repo) http.HandlerFunc {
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
		su, err := rp.SessionUser(r.Context(), tok)
		if err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		if !canManageApplications(su.AccountRole) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
			return
		}
		var body struct {
			Name                   string         `json:"name"`
			RedirectURIs           []string       `json:"redirect_uris"`
			PostLogoutRedirectURIs []string       `json:"post_logout_redirect_uris"`
			MaintenanceMode        bool           `json:"maintenance_mode"`
			MaintenanceHTML        string         `json:"maintenance_html"`
			AdminsOnlyLogin        bool           `json:"admins_only_login"`
			LoginMethods           map[string]any `json:"login_methods"`
			Theme                  map[string]any `json:"theme"`
			RiskPolicy             map[string]any `json:"risk_policy"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		name := strings.TrimSpace(body.Name)
		if len(name) < 2 || len(name) > 120 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_name"})
			return
		}
		uris := make([]string, 0, len(body.RedirectURIs))
		for _, u := range body.RedirectURIs {
			v := strings.TrimSpace(u)
			if v != "" {
				if !redirectOK(v) {
					fail(w, 400, "invalid_redirect_uri")
					return
				}
				uris = append(uris, v)
			}
		}
		postLogoutURIs := make([]string, 0, len(body.PostLogoutRedirectURIs))
		for _, u := range body.PostLogoutRedirectURIs {
			v := strings.TrimSpace(u)
			if v != "" {
				if !redirectOK(v) {
					fail(w, 400, "invalid_redirect_uri")
					return
				}
				postLogoutURIs = append(postLogoutURIs, v)
			}
		}
		maintenanceHTML := strings.TrimSpace(body.MaintenanceHTML)
		if len(maintenanceHTML) > 10000 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "maintenance_html_too_long"})
			return
		}
		if body.LoginMethods == nil {
			body.LoginMethods = map[string]any{}
		}
		if body.Theme == nil {
			body.Theme = map[string]any{}
		}
		if body.RiskPolicy == nil {
			body.RiskPolicy = map[string]any{}
		}

		app, plainSecret, err := rp.CreateApplication(
			r.Context(),
			su.OrgID,
			name,
			uris,
			postLogoutURIs,
			body.MaintenanceMode,
			maintenanceHTML,
			body.AdminsOnlyLogin,
			body.LoginMethods,
			body.Theme,
			body.RiskPolicy,
		)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":                        true,
			"id":                        app.ID.String(),
			"name":                      app.Name,
			"client_id":                 app.ClientID,
			"client_secret":             plainSecret,
			"redirect_uris":             app.RedirectURIs,
			"post_logout_redirect_uris": app.PostLogoutRedirectURIs,
			"maintenance_mode":          app.MaintenanceMode,
			"admins_only_login":         app.AdminsOnlyLogin,
			"login_methods":             app.LoginMethods,
			"theme":                     app.Theme,
			"risk_policy":               app.RiskPolicy,
			"created_at":                app.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		})
	}
}

func handleUpdateApplication(rp *repo.Repo) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPut {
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
		if !canManageApplications(su.AccountRole) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
			return
		}
		appID, err := uuid.Parse(strings.TrimSpace(chi.URLParam(r, "id")))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_app_id"})
			return
		}
		var body struct {
			Name                   string         `json:"name"`
			RedirectURIs           []string       `json:"redirect_uris"`
			PostLogoutRedirectURIs []string       `json:"post_logout_redirect_uris"`
			MaintenanceMode        bool           `json:"maintenance_mode"`
			MaintenanceHTML        string         `json:"maintenance_html"`
			AdminsOnlyLogin        bool           `json:"admins_only_login"`
			LoginMethods           map[string]any `json:"login_methods"`
			Theme                  map[string]any `json:"theme"`
			RiskPolicy             map[string]any `json:"risk_policy"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		name := strings.TrimSpace(body.Name)
		if len(name) < 2 || len(name) > 120 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_name"})
			return
		}
		uris := make([]string, 0, len(body.RedirectURIs))
		for _, u := range body.RedirectURIs {
			v := strings.TrimSpace(u)
			if v != "" {
				if !redirectOK(v) {
					fail(w, 400, "invalid_redirect_uri")
					return
				}
				uris = append(uris, v)
			}
		}
		postLogoutURIs := make([]string, 0, len(body.PostLogoutRedirectURIs))
		for _, u := range body.PostLogoutRedirectURIs {
			v := strings.TrimSpace(u)
			if v != "" {
				if !redirectOK(v) {
					fail(w, 400, "invalid_redirect_uri")
					return
				}
				postLogoutURIs = append(postLogoutURIs, v)
			}
		}
		maintenanceHTML := strings.TrimSpace(body.MaintenanceHTML)
		if len(maintenanceHTML) > 10000 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "maintenance_html_too_long"})
			return
		}
		if body.LoginMethods == nil {
			body.LoginMethods = map[string]any{}
		}
		if body.Theme == nil {
			body.Theme = map[string]any{}
		}
		if body.RiskPolicy == nil {
			body.RiskPolicy = map[string]any{}
		}

		app, err := rp.UpdateApplication(
			r.Context(),
			su.OrgID,
			appID,
			name,
			uris,
			postLogoutURIs,
			body.MaintenanceMode,
			maintenanceHTML,
			body.AdminsOnlyLogin,
			body.LoginMethods,
			body.Theme,
			body.RiskPolicy,
		)
		if err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "app_not_found"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":                        true,
			"id":                        app.ID.String(),
			"name":                      app.Name,
			"client_id":                 app.ClientID,
			"redirect_uris":             app.RedirectURIs,
			"post_logout_redirect_uris": app.PostLogoutRedirectURIs,
			"maintenance_mode":          app.MaintenanceMode,
			"admins_only_login":         app.AdminsOnlyLogin,
			"login_methods":             app.LoginMethods,
			"theme":                     app.Theme,
			"risk_policy":               app.RiskPolicy,
			"updated_at":                app.UpdatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		})
	}
}

func handleAppMaintenance(rp *repo.Repo) http.HandlerFunc {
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
		su, err := rp.SessionUser(r.Context(), tok)
		if err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		if !canManageApplications(su.AccountRole) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
			return
		}
		appID, err := uuid.Parse(strings.TrimSpace(chi.URLParam(r, "id")))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_app_id"})
			return
		}
		var body struct {
			Enabled bool   `json:"enabled"`
			HTML    string `json:"html"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		html := strings.TrimSpace(body.HTML)
		if len(html) > 10000 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "maintenance_html_too_long"})
			return
		}
		if err := rp.SetApplicationMaintenance(r.Context(), su.OrgID, appID, body.Enabled, html); err != nil {
			if err == repo.ErrNotFound {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "app_not_found"})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":               true,
			"id":               appID.String(),
			"maintenance_mode": body.Enabled,
		})
	}
}
