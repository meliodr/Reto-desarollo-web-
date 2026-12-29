#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export SISPLAN_KEYCLOAK_PASSWORD=$(openssl rand -hex 24)
export COMPOSE_PROJECT_NAME="sisplan-correo-$(openssl rand -hex 6)"
if ! docker image inspect "${SISPLAN_RUNNER:-sisplan-srs-check}" >/dev/null 2>&1; then
    docker build -t "${SISPLAN_RUNNER:-sisplan-srs-check}" -f ../../ci/Dockerfile.srs ../../ci
fi
trap 'docker compose down --volumes' EXIT
docker compose up -d --build keycloak
docker compose run --rm prueba
