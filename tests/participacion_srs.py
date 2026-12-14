"""RF-019: propuesta inicial de involucrados por API, autorizada por el Director de Área al elevar.

Solo en la base aislada de la CI. El acceso de Involucrado de la cuenta 15 se provisiona con SQL porque
la administración de membresías (RF-006) no tiene API; la participación, en cambio, ya no se asigna por SQL.
"""
import os
import subprocess
from uuid import uuid4

from f0_smoke import AREA_1

EMISOR = 'http://127.0.0.1:8080/realms/sisplan'
INVOLUCRADO = '30000000-0000-4000-8000-000000000015'


def membresia(activa):
    subprocess.run(['psql', '-Xq', '-h', '127.0.0.1', '-p', '55432', '-U', 'sisplan', '-d', 'sisplan',
                    '-v', 'ON_ERROR_STOP=1', '-v', 'activa=' + ('true' if activa else 'false')],
                   input=f"""BEGIN;
    SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';
    SET LOCAL sisplan.emisor='fixture'; SET LOCAL sisplan.sujeto='fixture';
    INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol)
    VALUES ('{EMISOR}','{INVOLUCRADO}','00000000-0000-4000-8000-000000000001','Involucrado')
    ON CONFLICT (emisor,sujeto,institucion_id) DO UPDATE SET rol='Involucrado', activa=:activa;
    UPDATE sisplan.membresia SET activa=:activa WHERE sujeto='{INVOLUCRADO}';
    COMMIT;""", text=True, check=True, env={**os.environ, 'PGPASSWORD': os.environ['SISPLAN_DB_PASSWORD']})


def comprobar(api):
    membresia(True)
    poa, _ = api('05', '/poas', 201, 'POST', {'anio': 2317, 'dependenciaId': AREA_1})
    path = '/poas/' + poa['id']
    data, h = api('05', path + '/programacion', 200); tag = h['ETag']
    persona = {'emisor': EMISOR, 'sujeto': INVOLUCRADO}
    assert persona in data['involucrados'] and data['participaciones'] == []
    producto, h = api('05', path + '/productos', 201, 'POST', {'nombre': 'Infraestructura virtual'}, tag); tag = h['ETag']
    yo = api('05', '/sesion', 200)[0]['actor']['sujeto']
    responsable = next(r for r in data['responsables'] if r['sujeto'] == yo)
    actividad = str(uuid4())
    _, h = api('05', path + '/actividades/' + actividad, 200, 'PUT', {
        'productoId': producto['id'], 'nombre': 'Instalar servidores', 'meta': '8', 'unidad': 'unidad',
        'responsable': responsable, 'inicio': '2317-01-01', 'fin': '2317-12-31',
        'meses': [None, '1', '2', '2', None, '2', '1'] + [None] * 5}, tag); tag = h['ETag']

    propuesta = dict(actividadId=actividad, **persona, responsabilidad='Instalar y documentar servidores',
                     avanzar=True, evidenciar=False)
    rutas = path + '/participaciones'
    api('05', rutas, 428, 'POST', propuesta)
    api('07', rutas, 403, 'POST', propuesta, tag)
    api('12', rutas, 404, 'POST', propuesta, tag)
    api('05', rutas, 422, 'POST', dict(propuesta, sujeto=yo), tag)
    api('05', rutas, 422, 'POST', dict(propuesta, responsabilidad='  '), tag)
    api('05', rutas, 404, 'POST', dict(propuesta, actividadId=str(uuid4())), tag)
    creada, h = api('05', rutas, 201, 'POST', propuesta, tag); tag = h['ETag']
    api('05', rutas, 409, 'POST', propuesta, tag)
    # Una segunda propuesta retirada antes de remitir no debe llegar a la versión aprobada.
    otra = str(uuid4())
    _, h = api('05', path + '/actividades/' + otra, 200, 'PUT', {
        'productoId': producto['id'], 'nombre': 'Configurar respaldos', 'meta': '1', 'unidad': 'unidad',
        'responsable': responsable, 'inicio': '2317-01-01', 'fin': '2317-12-31',
        'meses': [None] * 11 + ['1']}, tag); tag = h['ETag']
    retirada, h = api('05', rutas, 201, 'POST', dict(propuesta, actividadId=otra, evidenciar=True), tag); tag = h['ETag']
    _, h = api('05', rutas + '/' + retirada['id'] + '/retiro', 200, 'POST', {}, tag); tag = h['ETag']
    api('05', rutas + '/' + retirada['id'] + '/retiro', 409, 'POST', {}, tag)
    estados = {p['id']: p['estado'] for p in api('06', path + '/programacion', 200)[0]['participaciones']}
    assert estados == {creada['id']: 'propuesta', retirada['id']: 'retirada'}

    flujo = path + '/productos/' + producto['id'] + '/transiciones'
    _, h = api('05', flujo, 200, 'POST', {'accion': 'remitir'}, tag); tag = h['ETag']
    api('05', rutas, 409, 'POST', dict(propuesta, actividadId=otra), tag)
    director = api('06', '/sesion', 200)[0]['actor']['sujeto']
    _, h = api('06', flujo, 200, 'POST', {'accion': 'elevar'}, tag); tag = h['ETag']
    vigente = next(p for p in api('05', path + '/programacion', 200)[0]['participaciones'] if p['id'] == creada['id'])
    assert vigente['estado'] == 'autorizada' and vigente['decididaPor'] == director and vigente['decididaEn']
    _, h = api('03', flujo, 200, 'POST', {'accion': 'aprobar_tecnico'}, tag); tag = h['ETag']
    detalle = api('03', path + '/programacion', 200)[0]
    version = next(p['versionId'] for p in detalle['productos'] if p['id'] == producto['id'])

    # Autorizada no equivale a publicada: el involucrado aún no la ve.
    assert all(t['actividadId'] != actividad for t in api('sinMembresia', '/mis-actividades', 200)[0])
    for accion, actor in [('enviar', '03'), ('aprobar_area', '08'), ('consolidar', '03'), ('aprobar', '08'), ('publicar', '03')]:
        _, h = api(actor, path + '/transiciones', 200, 'POST',
                   {'accion': accion, 'versiones': [version] if accion == 'enviar' else None}, tag); tag = h['ETag']

    propias = [t for t in api('sinMembresia', '/mis-actividades', 200)[0] if t['poaId'] == poa['id']]
    assert [t['actividadId'] for t in propias] == [actividad], propias
    tarea = propias[0]
    assert (tarea['puedeAvanzar'], tarea['puedeEvidenciar'], tarea['responsabilidad']) == (True, False, propuesta['responsabilidad'])
    api('sinMembresia', path + '/programacion', 403)
    api('12', path + '/programacion', 404)
    eventos = [e for e in api('07', '/auditoria', 200)[0] if e['entidad'] == 'poa_participacion_propuesta']
    assert {e['referencia'] for e in eventos} >= {creada['id'], retirada['id']}
    membresia(False)
    print('RF019: propuesta por API, retiro antes de remitir, autorización al elevar, acceso solo tras publicar y con la atribución autorizada.')
