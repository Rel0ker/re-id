package mail

import (
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net"
	"net/smtp"
	"strings"

	"re-id/internal/config"
)

// SendMagicLinkHTML отправляет письмо со ссылкой входа (HTML).
// Транспорт: SMTP; на порту 465 — TLS сразу; на 587 и др. — STARTTLS, если сервер его объявляет.
func SendMagicLinkHTML(cfg config.MailSettings, toEmail, magicURL string) error {
	if cfg.Provider == "noop" || cfg.Provider == "console" {
		return nil
	}
	subj := cfg.MagicLinkSubject
	if subj == "" {
		subj = "Вход в re-id"
	}
	html := fmt.Sprintf(
		`<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;line-height:1.5">
<p>Нажмите кнопку, чтобы войти:</p>
<p><a href="%s" style="display:inline-block;padding:12px 20px;background:#111;color:#fff;text-decoration:none;border-radius:8px">Войти</a></p>
<p style="color:#666;font-size:14px">Если вы не запрашивали вход, проигнорируйте это письмо.</p>
<p style="color:#666;font-size:12px">Ссылка действует ограниченное время.</p>
<hr style="border:none;border-top:1px solid #eee;margin:20px 0" />
<p style="color:#999;font-size:11px;line-height:1.4">Техническое примечание: при поддержке сервером используется STARTTLS (порт submission) или TLS (порт 465).</p>
</body></html>`,
		magicURL,
	)
	return SendHTML(cfg, toEmail, subj, html)
}

func tlsConfig(host string, insecureSkipVerify bool) *tls.Config {
	return &tls.Config{
		ServerName:         host,
		MinVersion:         tls.VersionTLS12,
		InsecureSkipVerify: insecureSkipVerify,
	}
}

// SendHTML отправляет одно HTML-письмо через SMTP (implicit TLS на :465, иначе STARTTLS при объявлении сервером).
func SendHTML(cfg config.MailSettings, toEmail, subject, htmlBody string) error {
	from := cfg.FromAddress
	if from == "" {
		return fmt.Errorf("mail: MAIL_FROM_ADDRESS не задан")
	}
	fromName := cfg.FromName
	if fromName == "" {
		fromName = "re-id"
	}

	msg := buildMIME(fromName, from, toEmail, cfg.ReplyTo, subject, htmlBody)

	host := cfg.SMTPHost
	port := strings.TrimSpace(cfg.SMTPPort)
	if port == "" {
		port = "587"
	}
	addr := net.JoinHostPort(host, port)

	auth := smtp.PlainAuth("", cfg.SMTPUser, cfg.SMTPPassword, host)

	var conn net.Conn
	var err error
	if port == "465" {
		conn, err = tls.Dial("tcp", addr, tlsConfig(host, cfg.TLSInsecureSkipVerify))
	} else {
		conn, err = net.Dial("tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("smtp dial: %w", err)
	}
	defer conn.Close()

	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return fmt.Errorf("smtp client: %w", err)
	}
	defer func() { _ = c.Close() }()

	if port != "465" {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(tlsConfig(host, cfg.TLSInsecureSkipVerify)); err != nil {
				return fmt.Errorf("smtp starttls: %w", err)
			}
		}
	}

	if ok, _ := c.Extension("AUTH"); ok && cfg.SMTPUser != "" {
		if err := c.Auth(auth); err != nil {
			return fmt.Errorf("smtp auth: %w", err)
		}
	}

	return sendSMTPData(c, from, []string{toEmail}, msg)
}

func sendSMTPData(c *smtp.Client, from string, to []string, msg string) error {
	if err := c.Mail(from); err != nil {
		return err
	}
	for _, addr := range to {
		if err := c.Rcpt(addr); err != nil {
			return err
		}
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	_, err = w.Write([]byte(msg))
	if err != nil {
		return err
	}
	return w.Close()
}

func foldBase64Lines(encoded string) string {
	const lineLen = 76
	if len(encoded) <= lineLen {
		return encoded
	}
	var sb strings.Builder
	sb.Grow(len(encoded) + len(encoded)/lineLen*2)
	for len(encoded) > lineLen {
		sb.WriteString(encoded[:lineLen])
		sb.WriteString("\r\n")
		encoded = encoded[lineLen:]
	}
	sb.WriteString(encoded)
	return sb.String()
}

func messageID(fromAddr string) string {
	_, domain, ok := strings.Cut(fromAddr, "@")
	if !ok || strings.TrimSpace(domain) == "" {
		domain = "localhost"
	}
	var raw [16]byte
	_, _ = rand.Read(raw[:])
	return fmt.Sprintf("<%s@%s>", hex.EncodeToString(raw[:]), domain)
}

func buildMIME(fromName, fromAddr, toAddr, replyTo, subject, html string) string {
	b := strings.Builder{}
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Content-Type: text/html; charset=UTF-8\r\n")
	b.WriteString("Content-Transfer-Encoding: base64\r\n")
	b.WriteString("X-Re-ID-SMTP-Transport: tls-or-starttls-when-available\r\n")
	b.WriteString(fmt.Sprintf("Message-ID: %s\r\n", messageID(fromAddr)))
	b.WriteString(fmt.Sprintf("From: %s <%s>\r\n", quotePhrase(fromName), fromAddr))
	b.WriteString(fmt.Sprintf("To: <%s>\r\n", toAddr))
	if replyTo != "" {
		b.WriteString(fmt.Sprintf("Reply-To: %s\r\n", replyTo))
	}
	b.WriteString(fmt.Sprintf("Subject: %s\r\n", encodeSubject(subject)))
	b.WriteString("\r\n")
	b.WriteString(foldBase64Lines(base64.StdEncoding.EncodeToString([]byte(html))))
	b.WriteString("\r\n")
	return b.String()
}

func encodeSubject(s string) string {
	if s == "" {
		return ""
	}
	return fmt.Sprintf("=?UTF-8?B?%s?=", base64.StdEncoding.EncodeToString([]byte(s)))
}

func quotePhrase(s string) string {
	if strings.ContainsAny(s, `"\r\n`) {
		s = strings.ReplaceAll(s, `\`, `\\`)
		s = strings.ReplaceAll(s, `"`, `\"`)
		return `"` + s + `"`
	}
	return s
}
