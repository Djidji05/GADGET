#!/bin/bash
set -euo pipefail
umask 077

# Script de sauvegarde automatisé pour PostgreSQL sur Docker (Panyem)
# À placer dans /root/scripts/setup_backups.sh et à exécuter via cron

BACKUP_DIR="/root/backups/postgres"
DATE=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/db_backup_${DATE}.sql.gz"
TMP_FILE="${BACKUP_FILE}.tmp"
RETENTION_DAYS=7

cleanup() {
  rm -f "$TMP_FILE"
}
trap cleanup EXIT

CONTAINER_ID=$(docker ps -qf "label=com.docker.compose.service=db" | head -n 1 || true)
if [ -z "$CONTAINER_ID" ]; then
  CONTAINER_ID=$(docker ps -qf "name=db" | head -n 1 || true)
fi

if [ -z "$CONTAINER_ID" ]; then
  echo "❌ Erreur : Conteneur PostgreSQL introuvable." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

echo "Démarrage de la sauvegarde PostgreSQL..."

if docker exec "$CONTAINER_ID" sh -c 'pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-htfasil}"' | gzip > "$TMP_FILE" \
  && [ -s "$TMP_FILE" ] \
  && gzip -t "$TMP_FILE"; then
  mv "$TMP_FILE" "$BACKUP_FILE"
  echo "✅ Sauvegarde réussie : $BACKUP_FILE"
  find "$BACKUP_DIR" -type f -name "*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
  echo "Nettoyage des fichiers SQL de plus de $RETENTION_DAYS jours effectué."
else
  echo "❌ Erreur : Échec de la sauvegarde ou archive corrompue." >&2
  exit 1
fi

# Sauvegarde du dossier uploads (images produits/marques/bannières) si présent
UPLOADS_SRC="${UPLOADS_SRC:-/var/www/panyem/uploads}"
UPLOADS_BACKUP_DIR="/root/backups/uploads"
if [ -d "$UPLOADS_SRC" ]; then
  mkdir -p "$UPLOADS_BACKUP_DIR"
  UPLOADS_ARCHIVE="${UPLOADS_BACKUP_DIR}/uploads_${DATE}.tar.gz"
  if tar -czf "$UPLOADS_ARCHIVE" -C "$(dirname "$UPLOADS_SRC")" "$(basename "$UPLOADS_SRC")"; then
    echo "✅ Sauvegarde uploads réussie : $UPLOADS_ARCHIVE"
    find "$UPLOADS_BACKUP_DIR" -type f -name "uploads_*.tar.gz" -mtime +"$RETENTION_DAYS" -delete
  else
    echo "⚠️ Avertissement : Échec de la sauvegarde du dossier uploads." >&2
  fi
fi
