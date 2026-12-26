#!/bin/bash
set -euo pipefail
cd /opt/reid
for addr in http://127.0.0.1:18101/healthz https://id-re.ru/ https://id-re.ru/pet/ https://id-re.ru/.well-known/openid-configuration; do
  if ! curl --max-time 8 -fsS -o /dev/null "$addr"; then
    logger -p daemon.err -t reid "Failed health check: $addr"
  fi
done
docker exec -i reid-db psql -q -U reid -v ON_ERROR_STOP=1 <<'SQL'
DELETE FROM login_challenges WHERE expires_at<now();
DELETE FROM sessions WHERE expires_at<now();
DELETE FROM access_tokens WHERE expires_at<now();
DELETE FROM oauth_authorization_codes WHERE expires_at<now();
DELETE FROM oauth_refresh_tokens WHERE expires_at<now() OR revoked_at IS NOT NULL;
DELETE FROM rate_limit_buckets WHERE window_start<now()-interval '1 day';
DELETE FROM login_audit WHERE created_at<now()-interval '90 days';
SQL
