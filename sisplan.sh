#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here"
export COMPOSE_BAKE=false
state="$HOME/.local/state/sisplan-prueba-flujos"
cmd=${1:-ayuda}
case "$cmd" in
  iniciar|parar|cuenta|datos|comprobar|logs) ;;
  *) echo 'Uso: bash sisplan.sh iniciar | comprobar | logs | cuenta [analista, admin, super, responsable, director-area, director-plan, autoridad, auditor] | datos | parar'; exit 0;;
esac
if [[ $cmd == comprobar ]]; then
  export SISPLAN_DB_PASSWORD=check SISPLAN_APP_DB_PASSWORD=check2 SISPLAN_KEYCLOAK_PASSWORD=check3
else
  if [[ ! -f $state/env ]]; then
    [[ $cmd == iniciar ]] || { echo 'Primero usa iniciar'; exit 1; }
    mkdir -p "$state"
    for key in DB_PASSWORD APP_DB_PASSWORD KEYCLOAK_PASSWORD F0_PASSWORD F0_TOTP_SEED; do
      printf 'export SISPLAN_%s=%s\n' "$key" "$(openssl rand -hex 32)"
    done > "$state/env"
  fi
  source "$state/env"
fi
dc=(docker compose -p sisplan-prueba-flujos -f compose.yaml -f infra/keycloak/correo/demo.yaml -f infra/demo/prueba.yaml --profile institucional)
pg(){ "${dc[@]}" exec -T -e PGOPTIONS=-cdemo.emisor=http://127.0.0.1:18083/realms/sisplan postgres psql -X -q -v ON_ERROR_STOP=1 -U sisplan -d sisplan_demo_flujos; }
case "$cmd" in
  comprobar)
    "${dc[@]}" config -q
    docker image inspect mcr.microsoft.com/dotnet/sdk:10.0 >/dev/null
    test -x frontend/node_modules/.bin/ng
    python3 -B infra/keycloak/f0.py --help >/dev/null
    echo 'Configuración válida. No se inició la demo.'; exit;;
  cuenta)
    [[ -t 1 ]] || { echo 'Usa una terminal privada'; exit 1; }
    user=${2:-analista}
    case "$user" in analista|admin|super|responsable|director-area|director-plan|autoridad|auditor) ;; *) echo 'Cuenta no válida'; exit 1;; esac
    printf 'Usuario: f0-%s\nContraseña: %s\n' "$user" "$SISPLAN_F0_PASSWORD"
    if [[ $user == analista ]]; then echo 'Código: http://127.0.0.1:18025'; else
      read -r -p 'Pulsa Enter cuando se solicite el código: '
      PYTHONPATH=infra/keycloak python3 -B -c 'import os,sys,f0;print(f0.totp(f0.semilla_cuenta(os.environ["SISPLAN_F0_TOTP_SEED"],sys.argv[1])))' "$user"
    fi; exit;;
  logs) "${dc[@]}" logs --tail 40 keycloak api; exit;;
  parar) "${dc[@]}" stop; exit;;
  datos) python3 infra/demo/datos.py "$HOME/Downloads/Ejes y Objetivos DIGEMAPS.xlsx" "$HOME/Downloads/POA TI 2026 V2.xlsx" | pg; exit;;
esac
esperar() {
  echo "Esperando $1..."
  if ! curl -fs --connect-timeout 2 --max-time 5 --retry 60 --retry-all-errors --retry-delay 2 --retry-max-time 125 "$2" -o /dev/null; then
    echo "No respondió $1. Consulta: bash sisplan.sh logs" >&2
    return 1
  fi
}
if curl -fs --max-time 2 http://127.0.0.1:4200/ -o /dev/null; then
  echo 'El puerto 4200 ya está en uso. Si es SISPLAN, abre http://127.0.0.1:4200.' >&2
  exit 1
fi
"${dc[@]}" up -d --build --wait postgres buzon-sisplan keycloak
esperar Keycloak http://127.0.0.1:18083/realms/sisplan/.well-known/openid-configuration
python3 - <<'PY'
from pathlib import Path
import os
for src,dst in [('infra/keycloak/f0.py','f0.py'),('infra/postgres/fixtures-f0.sql','fixtures.sql')]:
    text=Path(src).read_text()
    assert '127.0.0.1:8080' in text
    (Path.home()/'.local/state/sisplan-prueba-flujos'/dst).write_text(text.replace('127.0.0.1:8080','127.0.0.1:18083'))
PY
cp infra/keycloak/sisplan-realm.json "$state/"
python3 "$state/f0.py" usuarios
python3 "$state/f0.py" correo-local
# Compilar en el contenedor, sin modificar bin/obj locales ni usar el SDK 9 del host.
export ConnectionStrings__SisplanMigraciones="Host=127.0.0.1;Port=55432;Database=sisplan_demo_flujos;Username=sisplan;Password=${SISPLAN_DB_PASSWORD}"
"${dc[@]}" run --rm --no-deps -e ConnectionStrings__SisplanMigraciones api bash -ec 'cp -R /src/. .; rm -rf bin obj; dotnet run --project Sisplan.Api.csproj -c Release --no-launch-profile -- --migrate'
unset ConnectionStrings__SisplanMigraciones
pg < "$state/fixtures.sql"
"${dc[@]}" up -d --no-deps --force-recreate api
esperar API http://127.0.0.1:5080/api/configuracion
unset SISPLAN_F0_PASSWORD SISPLAN_F0_TOTP_SEED SISPLAN_DB_PASSWORD SISPLAN_APP_DB_PASSWORD SISPLAN_KEYCLOAK_PASSWORD
cd frontend
[[ -x node_modules/.bin/ng ]] || npm ci
echo "SISPLAN: http://127.0.0.1:4200 · Buzón: http://127.0.0.1:18025"
exec node node_modules/@angular/cli/bin/ng.js serve --host 127.0.0.1 --proxy-config proxy.conf.json