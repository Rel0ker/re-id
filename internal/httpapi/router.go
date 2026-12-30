package httpapi

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"re-id/internal/config"
	"re-id/internal/repo"
)

func Mount(r chi.Router, cfg config.Config, rp *repo.Repo) {
	r.Get("/healthz", func(w http.ResponseWriter, wr *http.Request) {
		if err := rp.Pool.Ping(wr.Context()); err != nil {
			fail(w, 503, "unavailable")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})

	r.Get("/.well-known/webauthn", relatedOrigins(cfg))
	mountOIDC(r, cfg, rp)

	r.Route("/api/v1", func(api chi.Router) {
		api.Use(maxBody(1 << 16))
		api.Use(limit(rp))
		api.Get("/public/bootstrap", handlePublicBootstrap(cfg))
		api.Post("/register", handleRegister(cfg, rp))
		api.Post("/auth/email/send", handleEmailSend(cfg, rp))
		api.Post("/auth/password/login", handlePasswordLogin(cfg, rp))
		api.Post("/auth/email/verify", handleEmailVerify(cfg, rp))
		api.Post("/auth/email/choose-org", handleChooseOrg(cfg, rp))
		api.Post("/auth/switch-org", handleSwitchOrg(cfg, rp))
		api.Get("/auth/me", handleMe(rp))
		api.Post("/auth/logout", handleLogout(rp))
		api.Get("/org/members", handleOrgMembers(rp))
		api.Get("/applications", handleListApplications(rp))
		api.Post("/applications", handleCreateApplication(rp))
		api.Put("/applications/{id}", handleUpdateApplication(rp))
		api.Post("/applications/{id}/maintenance", handleAppMaintenance(rp))
	})
}

func discovery(cfg config.Config) http.HandlerFunc {
	type doc struct {
		Issuer                            string   `json:"issuer"`
		AuthorizationEndpoint             string   `json:"authorization_endpoint"`
		TokenEndpoint                     string   `json:"token_endpoint"`
		UserinfoEndpoint                  string   `json:"userinfo_endpoint"`
		JwksURI                           string   `json:"jwks_uri"`
		EndSessionEndpoint                string   `json:"end_session_endpoint,omitempty"`
		ResponseTypesSupported            []string `json:"response_types_supported"`
		SubjectTypesSupported             []string `json:"subject_types_supported"`
		IDTokenSigningAlgValuesSupported  []string `json:"id_token_signing_alg_values_supported"`
		ScopesSupported                   []string `json:"scopes_supported"`
		TokenEndpointAuthMethodsSupported []string `json:"token_endpoint_auth_methods_supported"`
		CodeChallengeMethodsSupported     []string `json:"code_challenge_methods_supported"`
		GrantTypesSupported               []string `json:"grant_types_supported"`
	}

	return func(w http.ResponseWriter, r *http.Request) {
		base := cfg.PublicIssuerURL
		docJSON := doc{
			Issuer:                            base,
			AuthorizationEndpoint:             browserOrigin(cfg, r) + "/oauth/authorize",
			TokenEndpoint:                     base + "/oauth/token",
			UserinfoEndpoint:                  base + "/userinfo",
			JwksURI:                           base + "/.well-known/jwks.json",
			EndSessionEndpoint:                browserOrigin(cfg, r) + "/oauth/logout",
			ResponseTypesSupported:            []string{"code"},
			SubjectTypesSupported:             []string{"public"},
			IDTokenSigningAlgValuesSupported:  []string{"RS256"},
			ScopesSupported:                   []string{"openid", "profile", "email", "offline_access"},
			TokenEndpointAuthMethodsSupported: []string{"client_secret_basic", "client_secret_post"},
			CodeChallengeMethodsSupported:     []string{"S256"},
			GrantTypesSupported:               []string{"authorization_code", "refresh_token"},
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		enc := json.NewEncoder(w)
		enc.SetEscapeHTML(false)
		_ = enc.Encode(docJSON)
	}
}
