#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

source .env
OUT_FILE="$BACKUP_DIR/ahsanfx_${MYSQL_DATABASE:-ahsan_fx}_${TIMESTAMP}.sql.gz"

docker exec ahsanfx-mysql mysqldump \
  -u root \
  -p"${MYSQL_ROOT_PASSWORD}" \
  --single-transaction \
  --routines \
  --triggers \
  "${MYSQL_DATABASE:-ahsan_fx}" | gzip > "$OUT_FILE"

echo "Backup created: $OUT_FILE"
