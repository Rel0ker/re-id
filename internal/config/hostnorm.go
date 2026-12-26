package config

import "strings"

// HostWithoutPort возвращает имя хоста без порта (учитывает IPv6).
func HostWithoutPort(hostPort string) string {
	h := strings.ToLower(strings.TrimSpace(hostPort))
	if strings.HasPrefix(h, "[") {
		if j := strings.LastIndexByte(h, ']'); j > 0 {
			inside := h[1:j]
			if j+2 <= len(h) && h[j+1] == ':' {
				return inside
			}
			return inside
		}
		return h
	}
	if i := strings.IndexByte(h, ':'); i >= 0 {
		return h[:i]
	}
	return h
}

// IsLoopbackHost — localhost и loopback для режима разработки.
func IsLoopbackHost(host string) bool {
	switch HostWithoutPort(host) {
	case "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}
