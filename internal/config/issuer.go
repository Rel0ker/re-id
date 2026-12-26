package config

import (
	"net/http"
	"strings"
)

// EffectiveIssuerURL — базовый URL для OIDC (issuer и префиксы эндпоинтов).
// На прод-доменах совпадает со схемой запроса и Host (включая зеркала).
func EffectiveIssuerURL(r *http.Request, cfg Config) string {
	host := HostWithoutPort(r.Host)
	if IsProdAuthHost(host) {
		return requestScheme(r) + "://" + strings.TrimSpace(r.Host)
	}
	if cfg.AllowLocalDev && IsLoopbackHost(host) {
		return requestScheme(r) + "://" + strings.TrimSpace(r.Host)
	}
	return cfg.PublicIssuerURL
}

func requestScheme(r *http.Request) string {
	if p := strings.TrimSpace(strings.ToLower(r.Header.Get("X-Forwarded-Proto"))); p == "http" || p == "https" {
		return p
	}
	if r.TLS != nil {
		return "https"
	}
	return "http"
}
