"""RF-010/RF-050: el ámbito de un expediente POA se comprueba por separado en cada consulta.

Usa el POA publicado del área 101 que dejan RF-019/RF-020, mientras la cuenta 12 actúa como Directora de
Tecnología (102) y la 15 como Involucrado.
"""
from uuid import uuid4

SUBRECURSOS = ['/programacion', '/ejecucion', '/ejecucion/cierre-anual', '/reprogramaciones', '/continuidades']


def comprobar(api, ctx):
    path, poa = ctx['path'], ctx['poa']
    saldo = f"/ejecucion/saldo?actividadId={ctx['otra']}&periodo=2317-12-01"

    # Mismo ámbito: cada función consulta el expediente y sus subrecursos.
    for cuenta in ['03', '04', '05', '06', '07', '08', '09']:
        for sub in SUBRECURSOS:
            api(cuenta, path + sub, 200 if sub != '/ejecucion/cierre-anual' else 204)
        assert poa in {p['id'] for p in api(cuenta, '/poas', 200)[0]}
    assert api('05', path + saldo, 200)[0]['programado'] == 1

    # Otra área: el expediente no existe para ella, tampoco en sus subrecursos, contadores ni bandeja.
    for sub in SUBRECURSOS + [saldo]:
        api('12', path + sub, 404)
    api('12', path + '/excel', 403)
    assert poa not in {p['id'] for p in api('12', '/poas', 200)[0]}
    assert all(poa not in (t.get('ruta') or '') for t in api('12', '/bandeja', 200)[0])

    # Un POA inexistente responde igual que uno ajeno, también para Planificación.
    for sub in SUBRECURSOS:
        api('03', f'/poas/{uuid4()}' + sub, 404)

    # El Involucrado solo consulta sus actividades; su participación no abre el expediente.
    for sub in SUBRECURSOS + ['/excel']:
        api('sinMembresia', path + sub, 403)
    for ruta in ['/poas', '/bandeja', '/auditoria', '/calendario', '/organizacion']:
        api('sinMembresia', ruta, 403)
    assert {t['poaId'] for t in api('sinMembresia', '/mis-actividades', 200)[0]} == {poa}

    # Funciones administrativas: estructura, calendario y (Administrador) bitácora, sin expedientes.
    for cuenta in ['01', '02']:
        for ruta in ['/poas', path + '/programacion', path + '/ejecucion', '/poas/pendientes-de-cierre', '/mis-actividades']:
            api(cuenta, ruta, 403)
        for ruta in ['/organizacion', '/calendario', '/bandeja']:
            api(cuenta, ruta, 200)
    api('02', '/auditoria', 200)
    api('01', '/auditoria', 403)

    # Bitácora y conformidades quedan en su función.
    for cuenta in ['03', '04', '05', '06', '08', '09', '12']:
        api(cuenta, '/auditoria', 403)
    for cuenta in ['03', '04', '05', '07', '08']:
        api(cuenta, '/conformidades-participacion', 403)
    print('RF010/RF050: ámbito por expediente en subrecursos, contadores y bandeja; Involucrado y funciones administrativas sin expedientes.')
