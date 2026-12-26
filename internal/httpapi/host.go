package httpapi

import (
	"net/http"

	"re-id/internal/config"
)

// AllowedHost разрешает только прод-домены авторизации; для локальной разработки —
// localhost / 127.0.0.1 при cfg.AllowLocalDev. Для /healthz проверка не применяется.
func AllowedHost(cfg config.Config) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/healthz" {
				next.ServeHTTP(w, r)
				return
			}
			host := config.HostWithoutPort(r.Host)
			if config.IsProdAuthHost(host) || host == "reid-api" {
				next.ServeHTTP(w, r)
				return
			}
			if cfg.AllowLocalDev && config.IsLoopbackHost(host) {
				next.ServeHTTP(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"error":"forbidden_host","detail":"use_configured_auth_domains"}`))
		})
	}
}
