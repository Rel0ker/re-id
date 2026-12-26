package httpapi

import (
	"net/http"
	"strings"
	"sync"
	"time"
)

type rateState struct {
	count int
	reset time.Time
}

type simpleLimiter struct {
	mu    sync.Mutex
	store map[string]rateState
}

func newSimpleLimiter() *simpleLimiter {
	return &simpleLimiter{
		store: make(map[string]rateState),
	}
}

func (l *simpleLimiter) allow(key string, max int, window time.Duration) bool {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	st, ok := l.store[key]
	if !ok || now.After(st.reset) {
		l.store[key] = rateState{
			count: 1,
			reset: now.Add(window),
		}
		return true
	}
	if st.count >= max {
		return false
	}
	st.count++
	l.store[key] = st
	return true
}

var authLimiter = newSimpleLimiter()

func authRateLimit(maxPerIP int, perIPWindow time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				next.ServeHTTP(w, r)
				return
			}
			p := strings.TrimSpace(r.URL.Path)
			if p == "/api/v1/auth/password/login" ||
				p == "/api/v1/auth/email/send" ||
				p == "/api/v1/auth/email/verify" ||
				p == "/api/v1/auth/email/choose-org" {
				ip := ClientIP(r)
				if ip == "" {
					ip = "unknown"
				}
				key := p + "|" + ip
				if !authLimiter.allow(key, maxPerIP, perIPWindow) {
					writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "rate_limited"})
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}
