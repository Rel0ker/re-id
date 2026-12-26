#!/bin/bash
set -eu
umask 077
cd /opt/reid/backups
name="reid-$(date -u +%F)"
docker exec reid-db pg_dump -U reid -Fc reid > "$name.dump.partial"
docker exec -i reid-db pg_restore -l < "$name.dump.partial" >/dev/null
mv "$name.dump.partial" "$name.dump"
python3 - "$name.sqlite" <<'PY'
import sqlite3,sys
with sqlite3.connect("file:../petdata/pet.sqlite?mode=ro",uri=True) as db, sqlite3.connect(sys.argv[1]) as dst: db.backup(dst)
PY
find . -maxdepth 1 -type f -name 'reid-????-??-??.*' -mtime +14 -delete
