#!/bin/sh
set -eu
mkdir -p dist
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o dist/reid-api ./cmd/reid-api
(cd web && NEXT_TELEMETRY_DISABLED=1 REID_API_URL=http://reid-api:8080 npm run build -- --webpack)
cp -R web/.next/static web/.next/standalone/.next/
cp -R web/public web/.next/standalone/
COPYFILE_DISABLE=1 tar --no-xattrs -czf dist/release.tar.gz --exclude='.env*' --exclude='*.sqlite*' --exclude='*.pem' dist/reid-api migrations examples/pet web/.next/standalone deploy
