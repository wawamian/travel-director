#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ENV_FILE="deploy/.env.ci-smoke"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.yml)
PROJECT=(-p "travel-director-ci-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}")

cleanup() {
  "${COMPOSE[@]}" "${PROJECT[@]}" down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -f "$ENV_FILE"
}
trap cleanup EXIT

command -v docker >/dev/null
command -v curl >/dev/null
docker compose version >/dev/null

cat >"$ENV_FILE" <<'EOF'
SITE_ADDRESS=:80
WEB_HTTP_PORT=18080
WEB_HTTPS_PORT=18443
POSTGRES_DB=travel_director
POSTGRES_USER=travel_director
POSTGRES_PASSWORD=ci-smoke-ephemeral-only
DATABASE_URL=postgresql://travel_director:ci-smoke-ephemeral-only@127.0.0.1:5432/travel_director
DATABASE_SSL=false
COOKIE_SECURE=false
TRUST_PROXY=true
PUBLIC_APP_URL=https://smoke.example.test
MAIL_PROVIDER=smtp
SMTP_HOST=smtp.example.test
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=ci-smoke
SMTP_PASSWORD=ci-smoke-not-a-real-secret
SMTP_FROM=smoke@example.test
VITE_DEMO_ENABLED=false
VITE_OPERATOR_NAME=CI Smoke Operator
VITE_SUPPORT_EMAIL=support@example.test
VITE_MODEL_PROVIDER_NAME=CI Fake Model
VITE_MAP_PROVIDER_NAME=CI Fake Map
VITE_ICP_NUMBER=
VITE_PSB_NUMBER=
VITE_PSB_URL=
GENERATION_WORKER_ENABLED=false
AMAP_WEB_SERVICE_KEY=
LLM_API_KEY=
LLM_BASE_URL=
LLM_MODEL=
EOF
chmod 600 "$ENV_FILE"

# Validate both supported Compose modes before starting the bundled DB smoke.
"${COMPOSE[@]}" "${PROJECT[@]}" config --quiet
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.managed-db.yml "${PROJECT[@]}" config --quiet

# Validate Caddy with the same configuration used by the web image.
docker run --rm -e SITE_ADDRESS=:80 -v "$ROOT/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile

"${COMPOSE[@]}" "${PROJECT[@]}" up --detach --build

for attempt in $(seq 1 90); do
  if curl --fail --silent --show-error http://127.0.0.1:18080/api/health >/tmp/travel-director-health.json 2>/dev/null \
    && curl --fail --silent --show-error http://127.0.0.1:18080/api/ready >/tmp/travel-director-ready.json 2>/dev/null; then
    break
  fi
  if [[ "$attempt" == 90 ]]; then
    "${COMPOSE[@]}" "${PROJECT[@]}" ps
    "${COMPOSE[@]}" "${PROJECT[@]}" logs --no-color --tail 120
    exit 1
  fi
  sleep 2
done

curl --fail --silent --show-error http://127.0.0.1:18080/ | grep --fixed-strings '<title>旅行导演 · 把向往导成旅程</title>' >/dev/null
curl --fail --silent --show-error http://127.0.0.1:18080/privacy | grep --fixed-strings '<div id="root"></div>' >/dev/null
curl --fail --silent --show-error http://127.0.0.1:18080/api/health | grep --fixed-strings '"status":"ok"' >/dev/null
curl --fail --silent --show-error http://127.0.0.1:18080/api/ready | grep --fixed-strings '"status":"ready"' >/dev/null

# Verify all migrations ran in the isolated bundled PostgreSQL container.
MIGRATIONS="$("${COMPOSE[@]}" "${PROJECT[@]}" exec -T postgres \
  psql -U travel_director -d travel_director -Atc 'SELECT count(*) FROM schema_migrations')"
[[ "$MIGRATIONS" == 4 ]]

"${COMPOSE[@]}" "${PROJECT[@]}" ps
printf 'DOCKER_SMOKE_OK migrations=%s health=ok ready=ok spa=ok caddy=ok\n' "$MIGRATIONS"
