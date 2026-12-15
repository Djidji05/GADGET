#!/bin/bash
set -euo pipefail

# Script de sauvegarde automatisé pour PostgreSQL sur Docker (Panyem)
# À placer dans /root/scripts/setup_backups.sh et à exécuter via cron

BACKUP_DIR="/root/backups/postgres"
PROJECT_DIR="${PROJECT_DIR:-/var/www/panyem}"

if [ -f "${PROJECT_DIR}/.env" ]; then
  # shellcheck disable=SC1091
  set -a
  . "${PROJECT_DIR}/.env"
  set +a
fi

DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-htfasil}"
DATE=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/db_backup_${DATE}.sql.gz"
RETENTION_DAYS=7

CONTAINER_ID=$(docker ps -qf "label=com.docker.compose.service=db" | head -n 1 || true)
if [ -z "$CONTAINER_ID" ]; then
  CONTAINER_ID=$(docker ps -qf "name=db" | head -n 1 || true)
fi

if [ -z "$CONTAINER_ID" ]; then
  echo "❌ Erreur : Conteneur PostgreSQL introuvable." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

echo "Démarrage de la sauvegarde de la base de données $DB_NAME..."

docker exec "$CONTAINER_ID" pg_dump -U "$DB_USER" -d "$DB_NAME" | gzip > "$BACKUP_FILE"

if [ -s "$BACKUP_FILE" ]; then
  echo "✅ Sauvegarde réussie : $BACKUP_FILE"
  find "$BACKUP_DIR" -type f -name "*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
  echo "Nettoyage des fichiers de plus de $RETENTION_DAYS jours effectué."
else
  echo "❌ Erreur : Le fichier de sauvegarde est vide." >&2
  rm -f "$BACKUP_FILE"
  exit 1
fi
