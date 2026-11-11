#!/usr/bin/env bash
#
# Ship the current main branch. Run this ON THE SERVER, from the deploy/ dir:
#
#   ./deploy.sh
#
# Pulls, rebuilds the image, applies migrations, then restarts the app. Caddy and
# Postgres are left running throughout, so TLS and data are untouched.
#
set -euo pipefail

cd "$(dirname "$0")"
COMPOSE=(docker compose -f docker-compose.prod.yml)

if [[ ! -f .env ]]; then
  echo "error: deploy/.env is missing. Copy env.example and fill it in." >&2
  exit 1
fi

echo "==> Pulling latest code"
git -C .. pull --ff-only

# A new id per deploy. Phones running the previous build see it change via
# /api/version and reload themselves, instead of failing on a Server Action
# that no longer exists.
export BUILD_ID="$(date -u +%Y%m%d%H%M%S)"
echo "==> Building image as build ${BUILD_ID} (3-5 min on a 2 GB box; swap must be on)"
"${COMPOSE[@]}" build app

echo "==> Ensuring database is up"
"${COMPOSE[@]}" up -d postgres
"${COMPOSE[@]}" exec -T postgres sh -c 'until pg_isready -U postgres -d chills_erp; do sleep 1; done'

# Run from the admin image, which has the Prisma CLI. The runtime image carries
# only the standalone server and would fail with "prisma: not found".
echo "==> Applying migrations"
"${COMPOSE[@]}" --profile admin build admin
"${COMPOSE[@]}" --profile admin run --rm admin npx prisma migrate deploy

echo "==> Starting app and Caddy"
"${COMPOSE[@]}" up -d

echo "==> Waiting for health"
for i in $(seq 1 30); do
  if "${COMPOSE[@]}" exec -T app node -e \
      "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "    healthy"
    break
  fi
  if [[ $i -eq 30 ]]; then
    echo "error: app did not become healthy. Logs:" >&2
    "${COMPOSE[@]}" logs --tail=50 app >&2
    exit 1
  fi
  sleep 2
done

# Old image layers pile up fast and the disk is only 60 GB.
echo "==> Pruning old images"
docker image prune -f

echo
echo "Deployed. Live at https://$(grep -E '^DOMAIN=' .env | cut -d'"' -f2)"
