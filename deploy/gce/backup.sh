#!/usr/bin/env bash
# Nightly backup: Postgres dump + recordings + media store, 14-day retention.
# Cron: 0 3 * * * /opt/nordic-omni/deploy/gce/backup.sh >> /var/log/nordic-omni-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"

BACKUP_DIR=${BACKUP_DIR:-/var/backups/nordic-omni}
STAMP=$(date +%F-%H%M)
umask 077
mkdir -p "$BACKUP_DIR"

# Database (custom format, restorable with pg_restore).
docker compose exec -T db pg_dump -U postgres -d nordic_omni -Fc > "$BACKUP_DIR/db-$STAMP.dump"

# Call recordings and tenant media live on named volumes.
docker run --rm -v nordic-omni_recordings:/src:ro -v "$BACKUP_DIR":/backup alpine \
  tar czf "/backup/recordings-$STAMP.tgz" -C /src .
docker run --rm -v nordic-omni_media-data:/src:ro -v "$BACKUP_DIR":/backup alpine \
  tar czf "/backup/media-$STAMP.tgz" -C /src .

# Keep 14 days.
find "$BACKUP_DIR" -type f -mtime +14 -delete
echo "backup ok: $BACKUP_DIR ($STAMP)"
