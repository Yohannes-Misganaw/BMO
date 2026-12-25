#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

export DOMAIN=localhost POSTGRES_PASSWORD=load-test JWT_SECRET=load-test-secret-of-32-characters-or-more
export AI_SERVICE_TOKEN=load-test NODE_EXTRA_CA_CERTS=/tmp/taps-loadtest-ca.crt
compose() { docker compose --project-name taps-loadtest --file docker-compose.prod.yml --env-file /dev/null "$@"; }
trap 'compose down --volumes >/dev/null 2>&1' EXIT

compose up --detach --build --wait
compose exec -T db psql --quiet --username taps --dbname taps --set ON_ERROR_STOP=1 <loadtest/seed.sql
for _ in $(seq 30); do
  compose exec -T proxy test -s /data/caddy/pki/authorities/local/root.crt && break
  sleep 1
done
compose cp proxy:/data/caddy/pki/authorities/local/root.crt "$NODE_EXTRA_CA_CERTS"
compose exec -T db psql --username taps --dbname taps --tuples-only --no-align --field-separator , --command \
  "SELECT u.user_id, s.session_id FROM users u JOIN sessions s USING (user_id) WHERE u.username LIKE 'load%' ORDER BY u.username = 'load1' DESC" |
  node loadtest/run.mjs
