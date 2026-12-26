package httpapi

import (
	"net/http"
	"net/netip"
	"re-id/internal/repo"
	"strings"
)

// Buckets are shared by all API replicas. Only the trusted proxy may set the client IP.
func limit(rp *repo.Repo) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "POST" {
				next.ServeHTTP(w, r)
				return
			}
			ip, e := netip.ParseAddr(ClientIP(r))
			if e != nil {
				fail(w, 400, "invalid_ip")
				return
			}
			key := r.URL.Path
			if strings.HasPrefix(key, "/oauth/external/") {
				key = "/oauth/external"
			}
			max := 60
			switch key {
			case "/api/v1/register", "/api/v1/auth/email/send":
				max = 8
			case "/api/v1/auth/password/login", "/oauth/factor":
				max = 20
			case "/oauth/token", "/userinfo":
				max = 600
			}
			var count int
			var blocked bool
			err := rp.Pool.QueryRow(r.Context(), `WITH updated AS (
 INSERT INTO rate_limit_buckets(bucket_key,window_start,count) VALUES($1,date_trunc('minute',now()),1)
 ON CONFLICT(bucket_key) DO UPDATE SET window_start=excluded.window_start,
 count=CASE WHEN rate_limit_buckets.window_start=excluded.window_start THEN rate_limit_buckets.count+1 ELSE 1 END RETURNING count)
 SELECT count,EXISTS(SELECT FROM ip_blocklist WHERE $2::inet <<= cidr) FROM updated`, digest(ip.String()+"|"+key), ip.String()).Scan(&count, &blocked)
			if err != nil {
				fail(w, 503, "unavailable")
				return
			}
			if blocked {
				fail(w, 403, "forbidden")
				return
			}
			if count > max {
				w.Header().Set("Retry-After", "60")
				fail(w, 429, "rate_limited")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
