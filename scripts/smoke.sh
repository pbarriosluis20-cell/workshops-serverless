#!/usr/bin/env bash
# Smoke test post-deploy. Uso: bash scripts/smoke.sh https://dxxxx.cloudfront.net
set -euo pipefail
BASE_URL="${1:?Falta la URL base, p. ej. https://dxxxx.cloudfront.net}"

echo "→ GET /api/healthz"
curl -fsS --retry 5 --retry-delay 10 --retry-all-errors "$BASE_URL/api/healthz" | tee /tmp/health.json
echo
grep -q '"status":"ok"' /tmp/health.json

echo "→ GET /api/workshops"
curl -fsS "$BASE_URL/api/workshops?limit=1" > /dev/null

echo "→ POST /api/workshops sin token debe responder 401"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' \
  "$BASE_URL/api/workshops")
[ "$code" = "401" ] || { echo "Esperaba 401 y llegó $code"; exit 1; }

echo "→ GET / (frontend) y /config.json"
curl -fsS "$BASE_URL/" | grep -qi '<div id="root">'
curl -fsS "$BASE_URL/config.json" | grep -q userPoolId

echo "Smoke test OK"
