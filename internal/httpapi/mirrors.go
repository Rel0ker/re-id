package httpapi

import (
	"net/http"
	"strings"

	"re-id/internal/config"
)

const onlineOrigin = "https://id-re.online"

func mirrorEnabled(cfg config.Config) bool {
	return cfg.OnlineMirror && cfg.PublicIssuerURL == config.CanonicalIssuerURL
}

// Only the browser-facing URLs vary. The issuer, signing keys and subject
// namespace stay the same when a user changes networks.
func browserOrigin(cfg config.Config, r *http.Request) string {
	if mirrorEnabled(cfg) && r.Host == "id-re.online" {
		return onlineOrigin
	}
	return cfg.PublicIssuerURL
}

func validBrowserOrigin(cfg config.Config, r *http.Request) bool {
	if r.Host == "id-re.online" && !mirrorEnabled(cfg) {
		return false
	}
	return r.Header.Get("Origin") == browserOrigin(cfg, r)
}

// Next sends the public host separately on its internal, fixed API connection.
// Never interpolate an arbitrary forwarded host into an email.
func emailBase(cfg config.Config, r *http.Request) string {
	if mirrorEnabled(cfg) && config.HostWithoutPort(r.Host) == "reid-api" && r.Header.Get("X-ReID-Web-Host") == "id-re.online" {
		return onlineOrigin
	}
	return strings.TrimRight(strings.TrimSpace(cfg.Mail.PublicWebURL), "/")
}

func relatedOrigins(cfg config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if !mirrorEnabled(cfg) || r.Host != "id-re.ru" {
			http.NotFound(w, r)
			return
		}
		writeJSON(w, http.StatusOK, map[string][]string{"origins": {onlineOrigin}})
	}
}
