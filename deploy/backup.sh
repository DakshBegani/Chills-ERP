#!/usr/bin/env bash
#
# Nightly database backup. Keeps 7 days locally, and uploads to S3 if
# BACKUP_S3_BUCKET is set in deploy/.env.
#
# Install as a cron job (see docs/lightsail-deployment.md):
#   0 2 * * * /home/ubuntu/chills-erp/deploy/backup.sh >> /var/log/chills-backup.log 2>&1
#
# A backup that has never been restored is a guess, not a backup. Restore into a
# scratch database once, now, so you know the command works:
#   gunzip -c backups/chills-erp-YYYY-MM-DD.sql.gz \
#     | docker compose -f docker-compose.prod.yml exec -T postgres psql -U postgres -d scratch
#
set -euo pipefail

cd "$(dirname "$0")"
set -a; source .env; set +a

BACKUP_DIR="./backups"
STAMP="$(date +%F-%H%M)"
FILE="$BACKUP_DIR/chills-erp-$STAMP.sql.gz"

mkdir -p "$BACKUP_DIR"

echo "[$(date -Is)] dumping to $FILE"
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U postgres -d chills_erp --no-owner --clean \
  | gzip -9 > "$FILE"

# A dump that is suspiciously small means pg_dump failed mid-stream but gzip
# still exited 0. Catch it here rather than discovering it during a restore.
SIZE=$(wc -c < "$FILE")
if [[ "$SIZE" -lt 10000 ]]; then
  echo "[$(date -Is)] ERROR: dump is only ${SIZE} bytes — treating as failed" >&2
  mv "$FILE" "$FILE.suspect"
  exit 1
fi
echo "[$(date -Is)] wrote $(numfmt --to=iec "$SIZE")"

if [[ -n "${BACKUP_S3_BUCKET:-}" ]]; then
  echo "[$(date -Is)] uploading to s3://$BACKUP_S3_BUCKET/"
  aws s3 cp "$FILE" "s3://$BACKUP_S3_BUCKET/" --storage-class STANDARD_IA
fi

# Local retention. S3 lifecycle rules handle the remote copies.
find "$BACKUP_DIR" -name 'chills-erp-*.sql.gz' -mtime +7 -delete

echo "[$(date -Is)] done"
