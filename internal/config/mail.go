package config

import (
	"os"
	"strconv"
	"strings"
)

// MailSettings — доставка писем и ссылки magic-link.
type MailSettings struct {
	// Provider: smtp | console | noop
	Provider string

	// PublicWebURL — базовый URL фронта (куда вести из письма), без завершающего /
	PublicWebURL string

	SMTPHost     string
	SMTPPort     string
	SMTPUser     string
	SMTPPassword string

	// TLSInsecureSkipVerify — не проверять цепочку сертификата SMTP (только отладка / свой ЦС).
	TLSInsecureSkipVerify bool

	FromAddress string
	FromName    string
	ReplyTo     string

	MagicTTLMinutes  int
	MagicLinkSubject string

	DebugLogLink bool
}

func loadMail() MailSettings {
	ttl := getenvInt("MAIL_MAGIC_LINK_TTL_MINUTES", 15)
	return MailSettings{
		Provider:              strings.ToLower(strings.TrimSpace(getenv("MAIL_PROVIDER", "console"))),
		PublicWebURL:          trimSlash(getenv("MAIL_PUBLIC_WEB_URL", "")),
		SMTPHost:              getenv("SMTP_HOST", ""),
		SMTPPort:              getenv("SMTP_PORT", "587"),
		SMTPUser:              getenv("SMTP_USER", ""),
		SMTPPassword:          getenv("SMTP_PASSWORD", ""),
		TLSInsecureSkipVerify: getenvBool("SMTP_TLS_INSECURE_SKIP_VERIFY", false),
		FromAddress:           getenv("MAIL_FROM_ADDRESS", ""),
		FromName:              getenv("MAIL_FROM_NAME", "re-id"),
		ReplyTo:               getenv("MAIL_REPLY_TO", ""),
		MagicTTLMinutes:       ttl,
		MagicLinkSubject:      getenv("MAIL_MAGIC_LINK_SUBJECT", ""),
		DebugLogLink:          getenvBool("MAIL_DEBUG_LOG_LINK", false),
	}
}

func getenvInt(key string, def int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}
