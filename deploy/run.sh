#!/bin/bash
set -euo pipefail
cd -P /opt/reid
release=$1
[[ $release =~ ^[a-zA-Z0-9._-]+$ && -x "$PWD/$release/dist/reid-api" ]]
base="$PWD/$release"
# The database and keys live outside releases.
common=(--restart unless-stopped --cap-drop ALL --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m)
replace(){
 if docker inspect "$1" >/dev/null 2>&1; then docker stop "$1" >/dev/null && docker rm "$1" >/dev/null; fi
}
replace reid-api
docker run -d --name reid-api "${common[@]}" --network reid-net --memory 256m --user 65532:65532 -p 127.0.0.1:18101:8080 --env-file api.env -v "$PWD/signing.pem:/signing.pem:ro" -v "$base/dist/reid-api:/app/reid-api:ro" -v "$base/migrations:/app/migrations:ro" -w /app alpine:3.22 /app/reid-api
curl -fsS --retry-all-errors --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:18101/healthz
replace reid-web
docker run -d --name reid-web "${common[@]}" --network reid-net --memory 512m --user node -p 127.0.0.1:18102:3000 -v "$base/web/.next/standalone:/app:ro" -w /app -e HOSTNAME=0.0.0.0 -e PORT=3000 -e NODE_ENV=production -e REID_API_URL=http://reid-api:8080 node:22-bookworm-slim node server.js
curl -fsS --retry-all-errors --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:18102/ -o /dev/null
replace reid-pet
docker run -d --name reid-pet "${common[@]}" --memory 128m --user node -p 127.0.0.1:18103:3100 --env-file pet.env -v "$PWD/petdata:/data" -v "$base/examples/pet:/app:ro" -w /app node:22-bookworm-slim node server.mjs
curl -fsS --retry-all-errors --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:18103/ -o /dev/null
echo "$release" > current
