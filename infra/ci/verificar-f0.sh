#!/usr/bin/env bash
# Verificación sobre contenedores y volúmenes propios. Ejecutar desde la raíz del repositorio.
set -euo pipefail
umask 077
temporal=$(mktemp -d)
export COMPOSE_PROJECT_NAME="sisplan-f0-$(openssl rand -hex 6)"
if [[ ${SISPLAN_CI_INTERNA:-} != 1 ]]; then
export SISPLAN_DB_PASSWORD="$(openssl rand -hex 20)"
export SISPLAN_APP_DB_PASSWORD="$(openssl rand -hex 20)"
export SISPLAN_KEYCLOAK_PASSWORD="$(openssl rand -hex 20)"
fi
export SISPLAN_F0_PASSWORD="$(openssl rand -hex 20)"
export SISPLAN_F0_TOTP_SEED="$(openssl rand -hex 32)"
export SISPLAN_F0_TOTP_AUTORIDAD_ANTERIOR="$(openssl rand -hex 32)"
export ASPNETCORE_ENVIRONMENT=Development
export Sisplan__Oidc__Url=http://127.0.0.1:8080
api_pid=
web_pid=
limpiar() {
  if [[ $? -ne 0 && ${SISPLAN_CI_INTERNA:-} != 1 ]]; then
    # Mostrar sólo la clase de error de Keycloak, sin datos del navegador ni credenciales.
    docker compose --profile institucional logs --no-color keycloak 2>/dev/null \
      | sed -nE 's/.*type="([A-Z_]+)".*error="([a-z_]+)".*/Keycloak: \1 (\2)/p' | tail -12 || true
  fi
  if [[ -n "$web_pid" ]]; then kill "$web_pid" 2>/dev/null || true; fi
  if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; fi
  if [[ ${SISPLAN_CI_INTERNA:-} != 1 ]]; then docker compose --profile institucional down --volumes >/dev/null; fi
  rm -rf -- "$temporal"
}
trap limpiar EXIT

sql() {
  if [[ ${SISPLAN_CI_INTERNA:-} == 1 ]]; then
    PGPASSWORD="$SISPLAN_DB_PASSWORD" psql -h 127.0.0.1 -p 55432 -X -v ON_ERROR_STOP=1 -U sisplan -d "$@"
    return
  fi
  docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U sisplan -d "$@"
}
cadena_migracion() {
  echo "Host=127.0.0.1;Port=55432;Database=$1;Username=sisplan;Password=$SISPLAN_DB_PASSWORD"
}
export ConnectionStrings__SisplanMigraciones="$(cadena_migracion sisplan)"
export ConnectionStrings__Sisplan="Host=127.0.0.1;Port=55432;Database=sisplan;Username=sisplan_app;Password=$SISPLAN_APP_DB_PASSWORD;Maximum Pool Size=1"

if [[ ${SISPLAN_CI_INTERNA:-} != 1 ]]; then docker compose --profile institucional up -d --wait --wait-timeout 180; fi
export SISPLAN_CI_DESECHABLE=1
dotnet build backend/Sisplan.Api.csproj -c Release
api_dll=backend/bin/Release/net10.0/Sisplan.Api.dll
dotnet "$api_dll" --rutas > "$temporal/rutas.json"
python3 contracts/verificar_f0.py --rutas "$temporal/rutas.json"
dotnet "$api_dll" --migrate
dotnet "$api_dll" --migrate
sql sisplan < infra/postgres/fixtures-f0.sql
sql sisplan < tests/f0_db.sql
sql sisplan < tests/administracion_acceso_rls.sql

# Reproducir el ejecutable que existía antes de 0008 con su registro real de migraciones.
git -c core.autocrlf=false archive b8d1f4bbaa87b7814d4dab9aa2fc359872bbb1b0 backend | tar -x -C "$temporal"
sql sisplan -c 'CREATE DATABASE sisplan_anterior'
historica=$(cadena_migracion sisplan_anterior)
dotnet build "$temporal/backend/Sisplan.Api.csproj" -c Release
ConnectionStrings__Sisplan="$historica" dotnet "$temporal/backend/bin/Release/net10.0/Sisplan.Api.dll" --migrate
sql sisplan_anterior < infra/postgres/preparar-historicos.sql
sql sisplan_anterior < tests/f0_historicos.sql
# Un mapa incompleto debe dejar la base anterior intacta, lista para reintentar.
if ConnectionStrings__SisplanMigraciones="$historica" dotnet "$api_dll" --migrate; then
  echo 'Se aceptó un POA histórico sin institución asignada.' >&2
  exit 1
fi
sql sisplan_anterior < tests/f0_completar_historicos.sql
ConnectionStrings__SisplanMigraciones="$historica" dotnet "$api_dll" --migrate
ConnectionStrings__SisplanMigraciones="$historica" dotnet "$api_dll" --migrate
sql sisplan_anterior < tests/f0_verificar_historicos.sql

curl -fsS --retry 80 --retry-all-errors --retry-delay 2 --retry-max-time 180 --max-time 8 "$Sisplan__Oidc__Url/realms/sisplan/.well-known/openid-configuration" -o /dev/null
# Ocho usuarios del incremento anterior (la Autoridad ya tiene TOTP) y siete altas.
git archive 3ab90c257a11f18e525d00414677218f0b5927fe infra/keycloak | tar -x -C "$temporal"
python3 - "$temporal/infra/keycloak" <<'IDENTIDADES'
import os
import sys

sys.path.insert(0, sys.argv[1])
import f0 as anterior

anterior.CUENTAS = anterior.CUENTAS[:8]
anterior.alta_usuarios(os.environ["SISPLAN_F0_PASSWORD"], os.environ["SISPLAN_F0_TOTP_AUTORIDAD_ANTERIOR"])
IDENTIDADES
python3 infra/keycloak/f0.py usuarios
# La reprovisión de cuentas existentes debe conservar su contraseña original.
SISPLAN_F0_PASSWORD="$(openssl rand -hex 20)" python3 infra/keycloak/f0.py usuarios
dotnet "$api_dll" >"$temporal/api.log" 2>&1 &
api_pid=$!
if ! curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:5080/api/configuracion -o /dev/null; then
  cat "$temporal/api.log"
  exit 1
fi
tokens="$temporal/tokens.json"
(cd frontend && exec node node_modules/@angular/cli/bin/ng.js serve --host 127.0.0.1 --proxy-config proxy.conf.json --prebundle=false --live-reload=false) >"$temporal/angular.log" 2>&1 &
web_pid=$!
if ! curl -fsS --retry 60 --retry-connrefused --retry-delay 1 http://127.0.0.1:4200/ -o /dev/null; then
  cat "$temporal/angular.log"
  exit 1
fi
python3 infra/keycloak/f0.py tokens --salida "$tokens"
if [[ ${SISPLAN_CI_INTERNA:-} == 1 && ${SISPLAN_CASO:-} == cierre-anticipado ]]; then
  sql sisplan -c "UPDATE sisplan.institucion SET pei_habilitado=false, poa_habilitado=true WHERE id='00000000-0000-4000-8000-000000000001'"
  python3 tests/f2_f3_avance.py --tokens "$tokens" --modulo poa
  exit 0
fi
if [[ ${SISPLAN_CI_INTERNA:-} == 1 && ${SISPLAN_CASO:-} == correcciones ]]; then
  sql sisplan -c "UPDATE sisplan.institucion SET pei_habilitado=false, poa_habilitado=true WHERE id='00000000-0000-4000-8000-000000000001'"
  python3 tests/f2_f3_avance.py --tokens "$tokens" --modulo poa
  python3 tests/f2_f3_interfaz.py --modulo poa
  exit 0
fi
if [[ ${SISPLAN_CI_INTERNA:-} == 1 && ${SISPLAN_CASO:-} == alineacion ]]; then
  python3 tests/f1_publicacion.py --tokens "$tokens" --comprobar-poa
  exit 0
fi
python3 tests/f0_smoke.py --tokens "$tokens" --modo ambos
sql sisplan < tests/directorio_acceso.sql
python3 tests/acceso_aprobacion_srs.py "$tokens"
python3 tests/instituciones_srs.py "$tokens"
python3 tests/instituciones_interfaz.py "$tokens"
capturas="${RUNNER_TEMP:-$temporal}/sisplan-f0-capturas"
python3 tests/f0_interfaz.py --modo ambos --capturas "$capturas"
sql sisplan -c "UPDATE sisplan.institucion SET poa_habilitado=false WHERE id='00000000-0000-4000-8000-000000000001'"
python3 tests/f0_smoke.py --tokens "$tokens" --modo solo-pei
python3 tests/f0_interfaz.py --modo solo-pei --capturas "$capturas"

# La matriz F0 estresa una sola conexión. Para F1, permitir escrituras concurrentes
# en dos conexiones físicas del mismo PostgreSQL.
kill "$api_pid"
wait "$api_pid" || true
export ConnectionStrings__Sisplan="${ConnectionStrings__Sisplan%1}4"
dotnet "$api_dll" >"$temporal/api-f1.log" 2>&1 &
api_pid=$!
if ! curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:5080/api/configuracion -o /dev/null; then
  cat "$temporal/api-f1.log"
  exit 1
fi

poas_antes=$(sql sisplan -Atc 'SELECT count(*) FROM sisplan.poa')
sql sisplan < tests/f1_fallo_catalogo.sql
python3 tests/f1_catalogo.py --tokens "$tokens"
sql sisplan -c 'DROP TRIGGER f1_fallo_catalogo_ci ON sisplan.objetivo'
sql sisplan -c 'DROP FUNCTION sisplan.f1_fallo_catalogo_ci()'
python3 tests/f1_mapa.py --tokens "$tokens"
python3 tests/f1_indicadores.py --tokens "$tokens"
sql sisplan < tests/f1_indicador_legacy.sql
python3 tests/f1_publicacion.py --tokens "$tokens"
sql sisplan -c 'DROP TRIGGER f1_indicador_legacy_ci ON sisplan.indicador'
sql sisplan -c 'DROP FUNCTION sisplan.f1_indicador_legacy_ci()'
if [[ "$(sql sisplan -Atc 'SELECT count(*) FROM sisplan.poa')" != "$poas_antes" ]]; then
  echo 'La publicación autónoma del PEI cambió el conjunto de POA.' >&2
  exit 1
fi
echo 'F1.4: las publicaciones no generaron POA en PostgreSQL.'
python3 tests/f1_interfaz.py --capturas "$capturas"
sql sisplan -c "UPDATE sisplan.institucion SET pei_habilitado=false, poa_habilitado=true WHERE id='00000000-0000-4000-8000-000000000001'"
python3 tests/f0_smoke.py --tokens "$tokens" --modo solo-poa
python3 tests/f0_interfaz.py --modo solo-poa --capturas "$capturas"
sql sisplan -c "UPDATE sisplan.institucion SET pei_habilitado=true WHERE id='00000000-0000-4000-8000-000000000001'"
destinos="$temporal/destinos-poa.json"
python3 tests/f1_publicacion.py --tokens "$tokens" --comprobar-poa --destinos-poa "$destinos"

python3 - "$tokens" <<'PY'
import json
import os
import subprocess
import sys

with open(sys.argv[1]) as source:
    tokens = json.load(source)
env = os.environ.copy()
for name, key in {"ANALISTA": "04", "DIRECTOR": "03", "COMITE": "09", "AUTORIDAD": "08", "AUDITOR": "07"}.items():
    env[f"SISPLAN_{name}_TOKEN"] = tokens[key]
for test in ["pei", "pei_excel_import", "ejes", "objetivos", "indicadores", "flujo"]:
    subprocess.run([sys.executable, f"tests/{test}_smoke.py"], env=env, check=True)
PY
python3 tests/f1_interfaz.py --vinculos-poa --destinos-poa "$destinos" --capturas "$capturas"

# Ejecutar los nuevos recorridos autónomos tras cerrar la regresión F0/F1.
# La regresión completa puede superar la vigencia de los tokens de F0.
# Iniciar sesiones nuevas con el mismo flujo OIDC antes de las pruebas F2/F3.
tokens="$temporal/tokens-f2-f3.json"
python3 infra/keycloak/f0.py tokens --salida "$tokens"

sql sisplan -c "UPDATE sisplan.institucion SET poa_habilitado=false WHERE id='00000000-0000-4000-8000-000000000001'"
python3 tests/f2_f3_avance.py --tokens "$tokens" --modulo pei
python3 tests/f2_f3_interfaz.py --modulo pei --capturas "$capturas"
sql sisplan -c "UPDATE sisplan.institucion SET pei_habilitado=false, poa_habilitado=true WHERE id='00000000-0000-4000-8000-000000000001'"
python3 tests/f2_f3_avance.py --tokens "$tokens" --modulo poa
python3 tests/f2_f3_interfaz.py --modulo poa --capturas "$capturas"
