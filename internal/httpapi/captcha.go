package httpapi

import (
	"net/http"
	"strings"

	"re-id/internal/config"
	"re-id/internal/yandexcaptcha"
)

// checkSmartCaptcha возвращает false, если уже записан ответ в w.
func checkSmartCaptcha(w http.ResponseWriter, r *http.Request, cfg config.Config, smartToken, captchaToken string) bool {
	sk := strings.TrimSpace(cfg.SmartCaptchaServerKey)
	if sk == "" {
		return true
	}
	tok := strings.TrimSpace(smartToken)
	if tok == "" {
		tok = strings.TrimSpace(captchaToken)
	}
	if tok == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "captcha_required"})
		return false
	}
	ip := ClientIP(r)
	if !yandexcaptcha.Validate(r.Context(), sk, tok, ip, cfg.SmartCaptchaFailOpen, cfg.SmartCaptchaTimeout) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "captcha_failed"})
		return false
	}
	return true
}
