"""RF-019/020/061/062. Formulación en el área adicional y correspondencias de directorio."""
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from f0_smoke import A, AREA_1, AREA_2
from formulacion_srs import completar_ficha
from participacion_srs import EMISOR, INVOLUCRADO, directora_tecnologia, sql
from poa_excel_integrada_srs import matriz


def comprobar(api, base, token):
    # El propietario de datos prepara dos homónimos. La aplicación solo consulta.
    homonimo = str(uuid4())
    sql(f"""INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol)
        VALUES ('{EMISOR}','{homonimo}','{A}','Involucrado');
        INSERT INTO sisplan.directorio_laboral(institucion_id,emisor,sujeto,nombre,cargo,dependencia_id) VALUES
        ('{A}','{EMISOR}','{INVOLUCRADO}','Ana Suárez','Analista','{AREA_1}'),
        ('{A}','{EMISOR}','{homonimo}','Ana Suárez','Técnica','{AREA_2}');""")
    try:
        escenario(api, base, token)
    finally:
        directora_tecnologia(False)
        sql(f"""DELETE FROM sisplan.directorio_laboral WHERE institucion_id='{A}' AND emisor='{EMISOR}'
                 AND sujeto IN ('{INVOLUCRADO}','{homonimo}');
                 DELETE FROM sisplan.membresia WHERE institucion_id='{A}' AND emisor='{EMISOR}' AND sujeto='{homonimo}';""")


def escenario(api, base, token):
    poa, _ = api('04', '/poas', 201, 'POST', {'anio': 2353, 'dependenciaId': AREA_1})
    ruta = '/poas/' + poa['id']
    programacion = ruta + '/programacion'
    detalle, h = api('05', programacion, 200)
    tag = h['ETag']

    def cargar(area, codigo=200):
        url = base + ruta + '/excel' + ('?dependenciaId=' + area if area else '')
        req = Request(url, data=matriz(2353, 'Eje de servicios', 'Ana Suárez'), headers={
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Authorization': 'Bearer ' + token, 'X-Institucion-Id': A, 'If-Match': tag})
        try:
            respuesta = urlopen(req, timeout=15)
        except HTTPError as error:
            respuesta = error
        with respuesta:
            assert respuesta.status == codigo, (respuesta.status, respuesta.read()[:300])
            return json.load(respuesta)

    inicial = cargar(AREA_1)
    cargar(AREA_2, 422)  # aún no inscrita
    _, h = api('04', ruta + '/areas/' + AREA_2, 201, 'PUT', {}, tag)
    tag = h['ETag']
    cargar(None, 422)  # Planificación debe elegir el área, incluso si hay una revisión previa
    carga = cargar(AREA_2)
    assert carga['id'] != inicial['id'] and cargar(AREA_2)['id'] == carga['id']
    assert carga['dependenciaId'] == AREA_2 and carga['requiereMotivoDestino']
    assert {c['dependenciaId'] for c in carga['cuentas'] if c['nombre'] == 'Ana Suárez'} == {AREA_1, AREA_2}
    assert any(i['campo'] == 'involucrados' and 'varias cuentas' in i['causa'] for i in carga['revision']['incidencias'])
    assert api('05', ruta + '/excel', 200)[0]['id'] == inicial['id']
    assert api('12', ruta + '/excel', 200)[0]['id'] == carga['id']
    api('05', ruta + '/excel?dependenciaId=' + AREA_2, 204)
    api('12', ruta + '/excel?dependenciaId=' + AREA_1, 204)

    persona = dict(emisor=EMISOR, sujeto=INVOLUCRADO)
    vinculo = dict(origen='Ana Suárez', persona=persona, unidadOrigenId=AREA_1,
                   responsabilidad='Verificar la instalación', avanzar=False, evidenciar=True)
    responsable = api('12', programacion, 200)[0]['responsables'][0]
    filas = [dict(filaExcel=f['filaExcel'], codigo=f['codigo'], producto=f['producto'], actividad=f['actividad'],
                  unidad='unidad', meta='1', meses=f['meses'], regla='acumulativa', responsable=responsable,
                  inicio='2353-01-01', fin='2353-12-31', participantes=[vinculo]) for f in carga['revision']['filas']]
    confirmar = ruta + '/excel/' + carga['id'] + '/confirmar'
    motivo = 'Planificación entrega estas actividades a Tecnología.'
    api('05', confirmar, 404, 'POST', dict(filas=filas, motivoDestino=motivo), tag)
    assert 'motivoDestino' in api('12', confirmar, 422, 'POST', dict(filas=filas), tag)[0]['errors']
    for cambios, campo in [
        (dict(responsable=detalle['responsables'][0]), 'responsable'),
        (dict(inicio='2353-02-01'), 'meses'),
        (dict(participantes=[]), 'involucrados'),
        (dict(participantes=[dict(vinculo, unidadOrigenId=AREA_2)]), 'involucrados'),
        (dict(participantes=[dict(vinculo, persona=responsable)]), 'involucrados'),
        (dict(participantes=[dict(origen='Ana Suárez', motivoExclusion=' ')]), 'involucrados'),
    ]:
        datos = dict(filas=[filas[0], dict(filas[1], **cambios)], motivoDestino=motivo)
        error, _ = api('12', confirmar, 422, 'POST', datos, tag)
        assert f'fila 13: {campo}' in error['errors'], error
        actual, h = api('04', programacion, 200)
        assert not actual['productos'] and not actual['actividades'] and not actual['participaciones']
        assert h['ETag'] == tag and not api('12', ruta + '/excel', 200)[0]['confirmada']

    filas[1]['participantes'] = [dict(origen='Ana Suárez', motivoExclusion='Referencia informativa, sin tareas asignadas.')]
    _, h = api('12', confirmar, 200, 'POST', dict(filas=filas, motivoDestino=motivo), tag)
    tag = h['ETag']
    actual = api('04', programacion, 200)[0]
    assert len(actual['productos']) == 2 and all(p['dependenciaId'] == AREA_2 for p in actual['productos'])
    assert not api('05', programacion, 200)[0]['productos']
    assert next(p for p in actual['involucrados'] if p['sujeto'] == INVOLUCRADO)['dependenciaId'] == AREA_1
    propuesta, = actual['participaciones']
    assert propuesta['requiereConformidad'] and propuesta['estado'] == 'propuesta'
    actividad = next(a for a in actual['actividades'] if a['id'] == propuesta['actividadId'])
    producto = actividad['productoId']
    otra = next(a for a in actual['actividades'] if a != actividad)
    datos = dict(actividadId=otra['id'], **persona, responsabilidad='Apoyar', unidadOrigenId=AREA_1)
    api('05', ruta + '/participaciones', 404, 'POST', datos, tag)
    api('12', ruta + '/participaciones', 422, 'POST', dict(datos, unidadOrigenId=AREA_2), tag)
    extra, h = api('12', ruta + '/participaciones', 201, 'POST', datos, tag)
    api('12', ruta + '/participaciones/' + extra['id'] + '/retiro', 200, 'POST', {}, h['ETag'])

    tag = completar_ficha(api, ruta, producto, '12')
    flujo = ruta + '/productos/' + producto + '/transiciones'
    _, h = api('12', flujo, 200, 'POST', {'accion': 'remitir'}, tag)
    tag = h['ETag']
    directora_tecnologia(True)
    api('12', flujo, 409, 'POST', {'accion': 'elevar'}, tag)
    conformidades = '/conformidades-participacion'
    pendiente = next(x for x in api('06', conformidades, 200)[0] if x['id'] == propuesta['id'])
    assert pendiente['area'] == 'Tecnología'
    api('12', conformidades + '/propuesta/' + propuesta['id'], 404, 'POST', {'conforme': True})
    api('06', conformidades + '/propuesta/' + propuesta['id'], 200, 'POST', {'conforme': True})
    _, h = api('12', flujo, 200, 'POST', {'accion': 'elevar'}, tag)
    sql(f"UPDATE sisplan.directorio_laboral SET activo=false WHERE sujeto='{INVOLUCRADO}' AND institucion_id='{A}';")
    api('03', flujo, 409, 'POST', {'accion': 'aprobar_tecnico'}, h['ETag'])
    sql(f"UPDATE sisplan.directorio_laboral SET activo=true WHERE sujeto='{INVOLUCRADO}' AND institucion_id='{A}';")
    api('03', flujo, 200, 'POST', {'accion': 'aprobar_tecnico'}, h['ETag'])

    cambios = ruta + '/participaciones/cambios'
    retiro = dict(productoId=producto, tipo='retirar', saliente=persona, actividades=[actividad['id']],
                  justificacion='Cesa el apoyo')
    api('05', cambios, 404, 'POST', retiro)
    baja, _ = api('04', cambios, 201, 'POST', retiro)
    decision = cambios + '/' + baja['id'] + '/decision'
    api('06', decision, 404, 'POST', {'aplicar': True})
    api('12', decision, 200, 'POST', {'aplicar': True})
    alta = dict(productoId=producto, tipo='agregar', entrante=persona, actividades=[actividad['id']],
                unidadOrigenId=AREA_1, responsabilidad='Dar seguimiento', justificacion='Reincorporación')
    api('04', cambios, 422, 'POST', dict(alta, unidadOrigenId=AREA_2))
    cambio, _ = api('04', cambios, 201, 'POST', alta)
    decision = cambios + '/' + cambio['id'] + '/decision'
    api('12', decision, 409, 'POST', {'aplicar': True})
    api('06', conformidades + '/cambio/' + cambio['id'], 200, 'POST', {'conforme': True})
    assert any(t['id'] == cambio['id'] and t['accion'] == 'Decidir cambio de participantes'
               for t in api('12', '/bandeja', 200)[0])
    api('12', decision, 200, 'POST', {'aplicar': True})
    assert not api('05', programacion, 200)[0]['cambiosParticipacion']
    print('RF019/020/061/062: dos áreas, homónimos, aislamiento, reversión, propuesta, conformidad y cambio.')
