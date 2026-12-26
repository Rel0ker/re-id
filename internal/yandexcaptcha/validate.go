package yandexcaptcha

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"time"
)

const validateEndpoint = "https://smartcaptcha.yandexcloud.net/validate"

// Validate проверяет токен виджета SmartCaptcha (GET validate).
// При failOpen=true и HTTP≠200 или сетевой ошибке возвращает ok=true — как в примере Яндекса.
// При failOpen=false в этих случаях возвращает ok=false.
func Validate(ctx context.Context, serverSecret, token, userIP string, failOpen bool, httpTimeout time.Duration) (ok bool) {
	if serverSecret == "" || token == "" {
		return false
	}
	if httpTimeout <= 0 {
		httpTimeout = 3 * time.Second
	}
	if userIP == "" {
		userIP = "0.0.0.0"
	}

	q := url.Values{}
	q.Set("secret", serverSecret)
	q.Set("token", token)
	q.Set("ip", userIP)
	u := validateEndpoint + "?" + q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		slog.Warn("smartcaptcha_request_build", "err", err.Error())
		return failOpen
	}

	client := &http.Client{Timeout: httpTimeout}
	resp, err := client.Do(req)
	if err != nil {
		slog.Warn("smartcaptcha_http_error", "err", err.Error())
		return failOpen
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		slog.Warn("smartcaptcha_read_body", "err", err.Error())
		return failOpen
	}

	if resp.StatusCode != http.StatusOK {
		slog.Warn("smartcaptcha_bad_status",
			"code", resp.StatusCode,
			"body", string(body),
		)
		return failOpen
	}

	var out struct {
		Status  string `json:"status"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		slog.Warn("smartcaptcha_json", "err", err.Error(), "body", string(body))
		return failOpen
	}

	if out.Status != "ok" {
		slog.Info("smartcaptcha_reject", "status", out.Status, "message", out.Message)
		return false
	}
	return true
}
