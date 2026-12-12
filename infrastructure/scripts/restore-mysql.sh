#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup_file.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
source .env

gunzip -c "$BACKUP_FILE" | docker exec -i ahsanfx-mysql mysql \
  -u root \
  -p"${MYSQL_ROOT_PASSWORD}" \
  "${MYSQL_DATABASE:-ahsan_fx}"

echo "Restore completed from: $BACKUP_FILE"
