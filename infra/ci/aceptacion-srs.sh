#!/usr/bin/env bash
# Sin puertos publicados ni acceso a volúmenes de la demo.
set -euo pipefail
cd "$(dirname "$0")"
export SISPLAN_MATRIZ_POA="${SISPLAN_MATRIZ_POA:-$HOME/Downloads/POA TI 2026 V2.xlsx}"
export SISPLAN_MATRIZ_PEI="${SISPLAN_MATRIZ_PEI:-$HOME/Downloads/Ejes y Objetivos DIGEMAPS.xlsx}"
[[ -f "$SISPLAN_MATRIZ_POA" ]] || { printf 'Falta la matriz de aceptación: %s\n' "$SISPLAN_MATRIZ_POA" >&2; exit 1; }
[[ -f "$SISPLAN_MATRIZ_PEI" ]] || { printf 'Falta la matriz PEI: %s\n' "$SISPLAN_MATRIZ_PEI" >&2; exit 1; }
project="sisplan-aceptacion-$(openssl rand -hex 6)"
export SISPLAN_DB_PASSWORD=$(openssl rand -hex 20) SISPLAN_APP_DB_PASSWORD=$(openssl rand -hex 20) SISPLAN_KEYCLOAK_PASSWORD=$(openssl rand -hex 20)
compose=(docker compose -p "$project" -f compose.srs.yaml)
trap '"${compose[@]}" down --volumes' EXIT
"${compose[@]}" build runner
"${compose[@]}" up -d --wait postgres keycloak
"${compose[@]}" run --rm runner