"""RF-019/RF-020: participación propuesta por API, autorizada por el Director de Área y conformidad de otra unidad.

Solo en la base aislada de la CI. Las identidades 15 y 12 se preparan como datos de prueba
y se restauran al terminar. La participación se solicita y decide por HTTP.
"""
import os
import subprocess
from uuid import uuid4

from f0_smoke import AREA_1

AREA_2 = '00000000-0000-4000-8000-000000000102'
INSTITUCION = '00000000-0000-4000-8000-000000000001'
EMISOR = 'http://127.0.0.1:8080/realms/sisplan'
INVOLUCRADO = '30000000-0000-4000-8000-000000000015'
CUENTA_12 = '30000000-0000-4000-8000-000000000012'


def sql(sentencias):
    subprocess.run(['psql', '-Xq', '-h', '127.0.0.1', '-p', '55432', '-U', 'sisplan', '-d', 'sisplan', '-v', 'ON_ERROR_STOP=1'],
                   input=f"""BEGIN;
    SET LOCAL sisplan.institucion_id='{INSTITUCION}';
    SET LOCAL sisplan.emisor='fixture'; SET LOCAL sisplan.sujeto='fixture';
    {sentencias}
    COMMIT;""", text=True, check=True, env={**os.environ, 'PGPASSWORD': os.environ['SISPLAN_DB_PASSWORD']})


def membresia(activa):
    valor = 'true' if activa else 'false'
    sql(f"""INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol)
    VALUES ('{EMISOR}','{INVOLUCRADO}','{INSTITUCION}','Involucrado')
    ON CONFLICT (emisor,sujeto,institucion_id) DO UPDATE SET rol='Involucrado', activa={valor};
    UPDATE sisplan.membresia SET activa={valor} WHERE sujeto='{INVOLUCRADO}';""")


def directora_tecnologia(activa):
    sql(f"UPDATE sisplan.membresia SET rol='{'DirectorArea' if activa else 'ResponsableArea'}' "
        f"WHERE sujeto='{CUENTA_12}' AND institucion_id='{INSTITUCION}';")


def comprobar(api, base, token):
    membresia(True)
    try:
        from participacion_multi_area_srs import comprobar as comprobar_multi
        comprobar_multi(api, base, token)
        contexto = propuesta_inicial(api)
        from cambio_participantes_srs import comprobar as comprobar_cambios
        comprobar_cambios(api, contexto)
        from alcance_srs import comprobar as comprobar_alcance
        comprobar_alcance(api, contexto)
        from modificacion_srs import comprobar as comprobar_modificacion
        contexto_modificacion = comprobar_modificacion(api)
        from descarte_srs import comprobar as comprobar_descarte
        comprobar_descarte(api, contexto_modificacion)
        from historial_informe_srs import comprobar as comprobar_historial_informe
        comprobar_historial_informe(api, contexto_modificacion)
    finally:
        directora_tecnologia(False)
        membresia(False)


def propuesta_inicial(api):
    poa, _ = api('05', '/poas', 201, 'POST', {'anio': 2317, 'dependenciaId': AREA_1})
    path = '/poas/' + poa['id']
    data, h = api('05', path + '/programacion', 200); tag = h['ETag']
    persona = {'emisor': EMISOR, 'sujeto': INVOLUCRADO}
    assert persona in data['involucrados'] and data['participaciones'] == []
    assert {AREA_1, AREA_2} <= {u['id'] for u in data['unidades']}
    producto, h = api('05', path + '/productos', 201, 'POST', {'nombre': 'Infraestructura virtual'}, tag); tag = h['ETag']
    yo = api('05', '/sesion', 200)[0]['actor']['sujeto']
    responsable = next(r for r in data['responsables'] if r['sujeto'] == yo)
    actividad = str(uuid4())
    _, h = api('05', path + '/actividades/' + actividad, 200, 'PUT', {
        'productoId': producto['id'], 'nombre': 'Instalar servidores', 'meta': '8', 'unidad': 'unidad',
        'responsable': responsable, 'inicio': '2317-01-01', 'fin': '2317-12-31',
        'meses': [None, '1', '2', '2', None, '2', '1'] + [None] * 5}, tag); tag = h['ETag']

    propuesta = dict(actividadId=actividad, **persona, responsabilidad='Instalar y documentar servidores',
                     avanzar=True, evidenciar=False, unidadOrigenId=AREA_1)
    rutas = path + '/participaciones'
    api('05', rutas, 428, 'POST', propuesta)
    api('07', rutas, 403, 'POST', propuesta, tag)
    api('12', rutas, 404, 'POST', propuesta, tag)
    api('05', rutas, 422, 'POST', dict(propuesta, sujeto=yo), tag)
    api('05', rutas, 422, 'POST', dict(propuesta, responsabilidad='  '), tag)
    api('05', rutas, 422, 'POST', dict(propuesta, unidadOrigenId=None), tag)
    api('05', rutas, 422, 'POST', dict(propuesta, unidadOrigenId=str(uuid4())), tag)
    api('05', rutas, 404, 'POST', dict(propuesta, actividadId=str(uuid4())), tag)
    creada, h = api('05', rutas, 201, 'POST', propuesta, tag); tag = h['ETag']
    api('05', rutas, 409, 'POST', propuesta, tag)
    # Una propuesta retirada antes de remitir no debe llegar a la versión aprobada.
    otra = str(uuid4())
    _, h = api('05', path + '/actividades/' + otra, 200, 'PUT', {
        'productoId': producto['id'], 'nombre': 'Configurar respaldos', 'meta': '1', 'unidad': 'unidad',
        'responsable': responsable, 'inicio': '2317-01-01', 'fin': '2317-12-31',
        'meses': [None] * 11 + ['1']}, tag); tag = h['ETag']
    retirada, h = api('05', rutas, 201, 'POST', dict(propuesta, actividadId=otra, evidenciar=True), tag); tag = h['ETag']
    _, h = api('05', rutas + '/' + retirada['id'] + '/retiro', 200, 'POST', {}, tag); tag = h['ETag']
    api('05', rutas + '/' + retirada['id'] + '/retiro', 409, 'POST', {}, tag)
    # La misma persona en otra actividad, ahora como procedente de Tecnología: exige conformidad.
    ajena, h = api('05', rutas, 201, 'POST', dict(propuesta, actividadId=otra, unidadOrigenId=AREA_2,
                                                  responsabilidad='Verificar respaldos'), tag); tag = h['ETag']
    estados = {p['id']: (p['estado'], p['requiereConformidad']) for p in api('06', path + '/programacion', 200)[0]['participaciones']}
    assert estados == {creada['id']: ('propuesta', False), retirada['id']: ('retirada', False), ajena['id']: ('propuesta', True)}

    from formulacion_srs import completar_ficha
    tag = completar_ficha(api, path, producto['id'])
    flujo = path + '/productos/' + producto['id'] + '/transiciones'
    _, h = api('05', flujo, 200, 'POST', {'accion': 'remitir'}, tag); tag = h['ETag']
    api('05', rutas, 409, 'POST', dict(propuesta, actividadId=otra), tag)
    api('06', flujo, 409, 'POST', {'accion': 'elevar'}, tag)

    # La Directora de Tecnología no ve el POA ajeno, pero sí el expediente que requiere su conformidad.
    directora_tecnologia(True)
    conformidades = '/conformidades-participacion'
    api('05', conformidades, 403)
    assert all(x['id'] != ajena['id'] for x in api('06', conformidades, 200)[0])
    pendiente = next(x for x in api('12', conformidades, 200)[0] if x['id'] == ajena['id'])
    assert (pendiente['objeto'], pendiente['producto'], pendiente['actividades'], pendiente['persona']) == (
        'propuesta', 'Infraestructura virtual', 'Configurar respaldos', INVOLUCRADO)
    assert any(t['id'] == ajena['id'] and t['accion'] == 'Dar conformidad de participación' for t in api('12', '/bandeja', 200)[0])
    api('12', path + '/programacion', 404)
    api('06', conformidades + '/propuesta/' + ajena['id'], 404, 'POST', {'conforme': True})
    api('12', conformidades + '/propuesta/' + ajena['id'], 422, 'POST', {'conforme': False})
    api('12', conformidades + '/propuesta/' + ajena['id'], 200, 'POST', {'conforme': True})
    api('12', conformidades + '/propuesta/' + ajena['id'], 404, 'POST', {'conforme': True})

    director = api('06', '/sesion', 200)[0]['actor']['sujeto']
    _, h = api('06', flujo, 200, 'POST', {'accion': 'elevar'}, tag); tag = h['ETag']
    vigentes = {p['id']: p for p in api('05', path + '/programacion', 200)[0]['participaciones']}
    assert vigentes[creada['id']]['estado'] == 'autorizada' and vigentes[creada['id']]['decididaPor'] == director
    assert vigentes[ajena['id']]['estado'] == 'autorizada' and vigentes[ajena['id']]['conformidad']['estado'] == 'conforme'
    _, h = api('03', flujo, 200, 'POST', {'accion': 'aprobar_tecnico'}, tag); tag = h['ETag']
    detalle = api('03', path + '/programacion', 200)[0]
    version = next(p['versionId'] for p in detalle['productos'] if p['id'] == producto['id'])

    # Autorizada no equivale a publicada: el involucrado aún no la ve.
    assert all(t['poaId'] != poa['id'] for t in api('sinMembresia', '/mis-actividades', 200)[0])
    _, h = api('05', path + '/transiciones', 200, 'POST', {'accion': 'enviar', 'versiones': [version]}, tag); tag = h['ETag']
    _, h = api('06', path + '/transiciones', 200, 'POST', {'accion': 'aprobar_area'}, tag); tag = h['ETag']
    for accion, actor in [('consolidar', '03'), ('aprobar', '08'), ('publicar', '03')]:
        _, h = api(actor, path + '/transiciones', 200, 'POST', {'accion': accion}, tag); tag = h['ETag']

    propias = {t['actividadId']: t for t in api('sinMembresia', '/mis-actividades', 200)[0] if t['poaId'] == poa['id']}
    assert set(propias) == {actividad, otra}, propias
    assert (propias[actividad]['puedeAvanzar'], propias[actividad]['puedeEvidenciar'], propias[actividad]['responsabilidad']) == (
        True, False, propuesta['responsabilidad'])
    assert propias[otra]['responsabilidad'] == 'Verificar respaldos'
    api('sinMembresia', path + '/programacion', 403)
    eventos = [e for e in api('07', '/auditoria', 200)[0] if e['entidad'] == 'poa_participacion_propuesta']
    assert {e['referencia'] for e in eventos} >= {creada['id'], retirada['id'], ajena['id']}
    print('RF019: propuesta por API, retiro antes de remitir, conformidad de otra unidad, autorización al elevar y acceso solo tras publicar.')
    return dict(path=path, poa=poa['id'], producto=producto['id'], actividad=actividad, otra=otra, version=version, persona=persona)
