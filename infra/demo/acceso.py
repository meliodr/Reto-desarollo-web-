"""Consulta una identidad F0 de la demo local, sin imprimir secretos en registros."""
import argparse
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'keycloak'))
from f0 import semilla_cuenta, totp

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('cuenta', nargs='?', default='analista', choices=['admin', 'super', 'analista', 'responsable', 'director-area', 'director-plan', 'autoridad', 'auditor'])
parser.add_argument('--codigo', action='store_true', help='Mostrar solo el segundo factor cuando lo solicite Keycloak')
args = parser.parse_args()
cuenta = args.cuenta
if not sys.stdout.isatty():
    sys.exit('Usa una terminal local interactiva.')
archivo = Path.home() / '.local/state/sisplan-local-demo/env'
config = dict(line.removeprefix('export ').split('=', 1) for line in archivo.read_text().splitlines() if '=' in line) if archivo.exists() else os.environ

if not config.get('SISPLAN_F0_TOTP_SEED') or not config.get('SISPLAN_F0_PASSWORD'):
    sys.exit('Falta configurar la demo F0 local; consulta infra/demo/README.md.')
if not args.codigo:
    print('Usuario: f0-' + cuenta)
    print('Contraseña:', config['SISPLAN_F0_PASSWORD'])
    input('Cuando Keycloak pida el código, pulsa Enter aquí. ')
semilla = semilla_cuenta(config['SISPLAN_F0_TOTP_SEED'], cuenta)
ahora = time.time()
if ahora % 30 >= 20:
    print('Esperando el siguiente código…', flush=True)
    time.sleep(30 - ahora % 30 + 0.1)
    ahora = time.time()
print('Código temporal:', totp(semilla, ahora), '· Caduca en', int(30 - ahora % 30), 's')