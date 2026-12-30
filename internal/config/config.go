package config

import (
	"os"
	"strings"
	"time"
)

type Config struct {
	HTTPAddr string

	// PublicIssuerURL — fallback issuer (канонический прод по умолчанию или локальный URL из .env).
	PublicIssuerURL string
	OnlineMirror    bool

	// AllowLocalDev — разрешить Host localhost / 127.0.0.1 / ::1 (AUTH_ALLOW_LOCALHOST).
	AllowLocalDev bool

	Mail MailSettings

	// AUTH_EMAIL_SECRET — секрет подписи magic-link (минимум 16 байт).
	AuthEmailSecret string

	PostgresURL string
	RedisURL    string

	// SESSION_TTL_HOURS — срок opaque-сессии после magic-link (по умолчанию 90 суток).
	SessionTTLHours int

	// EMBED_TOKEN_SECRET — секрет HMAC для валидации service_token в embed-потоке.
	EmbedTokenSecret string

	// Яндекс SmartCaptcha (https://smartcaptcha.yandexcloud.net/validate).
	SmartCaptchaServerKey string
	SmartCaptchaClientKey string // публичный ключ виджета → /api/v1/public/bootstrap
	SmartCaptchaFailOpen  bool
	SmartCaptchaTimeout   time.Duration
}

func Load() Config {
	return Config{
		HTTPAddr:              getenv("HTTP_ADDR", ":8080"),
		PublicIssuerURL:       trimSlash(getenv("PUBLIC_ISSUER_URL", CanonicalIssuerURL)),
		OnlineMirror:          getenvBool("REID_MIRRORS_ENABLED", false),
		AllowLocalDev:         getenvBool("AUTH_ALLOW_LOCALHOST", true),
		Mail:                  loadMail(),
		AuthEmailSecret:       getenv("AUTH_EMAIL_SECRET", ""),
		PostgresURL:           getenv("DATABASE_URL", "postgres://reid:reid@127.0.0.1:5432/reid?sslmode=disable"),
		RedisURL:              getenv("REDIS_URL", "redis://127.0.0.1:6379/0"),
		SessionTTLHours:       getenvInt("SESSION_TTL_HOURS", 2160),
		EmbedTokenSecret:      getenv("REID_EMBED_TOKEN_SECRET", ""),
		SmartCaptchaServerKey: getenv("YANDEX_SMARTCAPTCHA_SERVER_KEY", ""),
		SmartCaptchaClientKey: getenv("YANDEX_SMARTCAPTCHA_CLIENT_KEY", ""),
		SmartCaptchaFailOpen:  getenvBool("YANDEX_SMARTCAPTCHA_FAIL_OPEN", false),
		SmartCaptchaTimeout:   time.Duration(getenvInt("YANDEX_SMARTCAPTCHA_TIMEOUT_SECONDS", 3)) * time.Second,
	}
}

func getenv(key, def string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	return v
}

func getenvBool(key string, def bool) bool {
	v := strings.TrimSpace(strings.ToLower(os.Getenv(key)))
	switch v {
	case "":
		return def
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

func trimSlash(s string) string {
	return strings.TrimRight(strings.TrimSpace(s), "/")
}
