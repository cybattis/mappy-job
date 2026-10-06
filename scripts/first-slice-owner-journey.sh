#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Compose must not discover an owner's .env or start a credentialed Source job.
export COMPOSE_DISABLE_ENV_FILE=1
export COMPOSE_ENV_FILES=/dev/null
export FRANCE_TRAVAIL_SYNC_ENABLED=false
export FRANCE_TRAVAIL_CLIENT_ID=""
export FRANCE_TRAVAIL_CLIENT_SECRET=""
export LA_BONNE_ALTERNANCE_API_KEY=""
unset FRANCE_TRAVAIL_CLIENT_ID_FILE FRANCE_TRAVAIL_CLIENT_SECRET_FILE

# Install the browser revision required by the lockfile before expensive proofs.
# Playwright reuses an existing installation; first setup needs network access.
pnpm exec playwright install chromium

pnpm typecheck
pnpm build
pnpm test
pnpm test:browser
APP_PORT=3097 pnpm test:journey
APP_PORT=3098 pnpm test:secrets

echo "First-slice owner verification passed. All proof containers and volumes are disposable."
