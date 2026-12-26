package httpapi

import (
	"net/http"
	"strings"

	"re-id/internal/config"
)

func handlePublicBootstrap(cfg config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		captcha := strings.TrimSpace(cfg.SmartCaptchaServerKey) != ""
		out := map[string]any{
			"captcha_required": captcha,
			"mail_provider":    strings.TrimSpace(cfg.Mail.Provider),
		}
		if site := strings.TrimSpace(cfg.SmartCaptchaClientKey); captcha && site != "" {
			out["smartcaptcha_site_key"] = site
		}
		writeJSON(w, http.StatusOK, out)
	}
}
