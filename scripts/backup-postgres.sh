#!/usr/bin/env bash
# Sauvegarde automatique PostgreSQL pour Panyem (Docker Compose)
# Installation cron sur Hetzner (tous les jours à 03h00 UTC) :
#   chmod +x /var/www/panyem/scripts/backup-postgres.sh
#   (crontab -l 2>/dev/null; echo "0 3 * * * /var/www/panyem/scripts/backup-postgres.sh >> /var/log/panyem-backup.log 2>&1") | crontab -

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/var/www/panyem}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/panyem-postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y-%m-%d_%H-%M-%S)"

mkdir -p "$BACKUP_DIR"

if [ -f "$PROJECT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
fi

DB_USER="${DB_USER:?DB_USER must be set in .env}"
DB_NAME="${DB_NAME:-htfasil}"
OUT_FILE="$BACKUP_DIR/panyem_${DB_NAME}_${TIMESTAMP}.sql.gz"

echo "[$TIMESTAMP] Starting PostgreSQL backup -> $OUT_FILE"
cd "$PROJECT_DIR"
docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-acl | gzip -9 > "$OUT_FILE"

if [ ! -s "$OUT_FILE" ]; then
  echo "[$TIMESTAMP] ERROR: Backup file is empty!" >&2
  rm -f "$OUT_FILE"
  exit 1
fi

chmod 600 "$OUT_FILE"
find "$BACKUP_DIR" -type f -name "panyem_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[$TIMESTAMP] Backup completed successfully ($(du -h "$OUT_FILE" | cut -f1))."
