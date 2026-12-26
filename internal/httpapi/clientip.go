package httpapi

import (
	"net"
	"net/http"
	"strings"
)

// ClientIP возвращает IP клиента для проверки SmartCaptcha.
// Учитывает X-Forwarded-For (первый хоп), иначе X-Real-IP, иначе RemoteAddr.
func ClientIP(r *http.Request) string {
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[0])
	}
	if xr := strings.TrimSpace(r.Header.Get("X-Real-IP")); xr != "" {
		return xr
	}
	addr := r.RemoteAddr
	if host, _, err := net.SplitHostPort(addr); err == nil {
		return host
	}
	return addr
}
