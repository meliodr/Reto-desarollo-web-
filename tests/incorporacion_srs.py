"""RF-029/RF-031/RF-042/RF-043/RF-044: incorporación y corrección posterior al cierre por HTTP real."""
from datetime import date
from uuid import uuid4

from f0_smoke import AREA_1
from formulacion_srs import completar_ficha
from participacion_srs import sql

ANIO = 2356


def publicar_base(api, anio, mes, alineacion=None):
    poa, _ = api('05', '/poas', 201, 'POST', {'anio': anio, 'dependenciaId': AREA_1})
    path = f"/poas/{poa['id']}"
    detail, h = api('05', path + '/programacion', 200)
    responsible = next(r for r in detail['responsables'] if r['sujeto'] == api('05', '/sesion', 200)[0]['actor']['sujeto'])
    product, h = api('05', path + '/productos', 201, 'POST', {'nombre': 'Producto base de incorporación'}, h['ETag'])
    aid = str(uuid4())
    api('05', path + '/actividades/' + aid, 200, 'PUT', {
        'productoId': product['id'], 'nombre': 'Actividad base', 'meta': '1', 'unidad': 'unidad',
        'responsable': responsible, 'inicio': f'{anio}-01-01', 'fin': f'{anio}-12-31',
        'meses': [None] * (mes-1) + ['1'] + [None] * (12-mes)}, h['ETag'])
    tag = completar_ficha(api, path, product['id'])
    if alineacion:
        version_pei, eje, objetivo = alineacion
        api('04', path + '/pei', 200, 'PUT', {'peiVersionId': version_pei}, tag)
        api('05', path + '/alineacion/' + product['id'] + '/vinculo', 201, 'POST', {'ejeId': eje, 'objetivoId': objetivo})
        tag = api('05', path + '/programacion', 200)[1]['ETag']
    flow = path + '/productos/' + product['id'] + '/transiciones'
    for actor, action in [('05', 'remitir'), ('06', 'elevar'), ('03', 'aprobar_tecnico')]:
        _, h = api(actor, flow, 200, 'POST', {'accion': action}, tag)
        tag = h['ETag']
    version = next(p['versionId'] for p in api('03', path + '/programacion', 200)[0]['productos'] if p['id'] == product['id'])
    _, h = api('05', path + '/transiciones', 200, 'POST', {'accion': 'enviar', 'versiones': [version]}, tag)
    tag = h['ETag']
    _, h = api('06', path + '/transiciones', 200, 'POST', {'accion': 'aprobar_area'}, tag)
    tag = h['ETag']
    for action, actor in [('consolidar', '03'), ('aprobar', '08'), ('publicar', '03')]:
        _, h = api(actor, path + '/transiciones', 200, 'POST', {'accion': action}, tag)
        tag = h['ETag']

    return path, aid


def comprobar(api):
    # Provisiona solo calendario sintético; cada etapa del expediente se tramita por HTTP.
    quarter = (date.today().month - 1) // 3 * 3 + 1
    period = f"{ANIO}-{quarter:02d}-01"
    sql(f"""INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes)
        VALUES(gen_random_uuid(),'{period}','UTC','{{}}',current_date-1,current_date,now()+interval '1 day',now()-interval '1 day',now()+interval '1 day');
        INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id)
        SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='{period}' ON CONFLICT DO NOTHING;""")
    path, _ = publicar_base(api, ANIO, 1)

    route = path + '/incorporaciones'
    payload = {'nombre': 'Protocolo de continuidad', 'descripcion': 'Formalizar continuidad operativa.',
               'actividad': 'Publicar el protocolo', 'unidad': 'unidad', 'medioVerificacion': 'Acta de publicación',
               'justificacion': 'Incorporar el protocolo anual del servicio.', 'meta': '1',
               'meses': [None] * 10 + ['1', None]}
    api('07', route, 403, 'POST', payload)
    api('05', route, 422, 'POST', dict(payload, justificacion=' '))
    api('05', route, 422, 'POST', dict(payload, meta='2'))
    expediente, _ = api('05', route, 201, 'POST', payload)
    sql(f"UPDATE sisplan.calendario_trimestral SET limite_solicitudes=now()-interval '1 second' WHERE periodo='{period}';")
    api('05', route + '/' + expediente['id'] + '/decision', 409, 'POST', {'accion': 'presentar'})
    sql(f"UPDATE sisplan.calendario_trimestral SET inicio_solicitudes=now()-interval '1 second',limite_solicitudes=now()+interval '1 day' WHERE periodo='{period}';")
    api('06', route + '/' + expediente['id'] + '/decision', 403, 'POST', {'accion': 'presentar'})
    api('05', route + '/' + expediente['id'] + '/decision', 200, 'POST', {'accion': 'presentar'})
    presentada_en = next(e['presentadaEn'] for e in api('05', route, 200)[0] if e['id'] == expediente['id'])
    assert presentada_en is not None
    api('08', route + '/' + expediente['id'] + '/decision', 403, 'POST', {'accion': 'rechazar', 'motivo': 'Etapa ajena'})
    api('06', route + '/' + expediente['id'] + '/decision', 200, 'POST',
        {'accion': 'observar', 'motivo': 'Precisar el alcance del protocolo.'})
    # RF-043: después de presentar oportunamente el año se cierra; corrección y decisión siguen disponibles.
    sql(f"UPDATE sisplan.poa SET estado='cerrado' WHERE id='{path.split('/')[-1]}';")
    api('05', route + '/' + expediente['id'] + '/decision', 403, 'POST', {'accion': 'presentar'})
    api('06', route + '/' + expediente['id'] + '/decision', 200, 'POST', {
        'accion': 'remitir_correccion', 'campo': 'descripcion',
        'valor': 'Formalizar recuperación y escalamiento de incidentes.',
        'motivo': 'Se limita a precisar el alcance.'})
    api('03', route + '/' + expediente['id'] + '/decision', 200, 'POST',
        {'accion': 'autorizar_correccion', 'motivo': 'Se autoriza corregir solo la descripción.'})
    api('05', route + '/' + expediente['id'] + '/decision', 403, 'POST', {'accion': 'presentar'})
    api('05', route + '/' + expediente['id'] + '/decision', 200, 'POST', {
        'accion': 'corregir', 'valor': 'Protocolo de recuperación y escalamiento de incidentes.'})
    api('06', route + '/' + expediente['id'] + '/decision', 200, 'POST', {'accion': 'autorizar'})
    api('03', route + '/' + expediente['id'] + '/decision', 200, 'POST', {'accion': 'elevar'})
    api('08', route + '/' + expediente['id'] + '/decision', 200, 'POST', {'accion': 'aprobar'})
    before = api('03', path + '/programacion', 200)[0]
    before_v1 = {(c['producto'],c['numero']) for c in before['composiciones'] if c['poaVersion']==1}
    assert before_v1 == {('Producto base de incorporación',1)}
    published, _ = api('03', route + '/' + expediente['id'] + '/decision', 200, 'POST', {'accion': 'publicar'})
    assert published['numeroPoa'] == 2
    current = api('03', path + '/programacion', 200)[0]
    historical_v1 = {(c['producto'],c['numero']) for c in current['composiciones'] if c['poaVersion']==1}
    current_v2 = {(c['producto'],c['numero']) for c in current['composiciones'] if c['poaVersion']==2}
    assert historical_v1 == before_v1
    assert current_v2 == {('Producto base de incorporación',1),('Protocolo de continuidad',1)}
    after = api('07', route, 200)[0]
    entry = next(e for e in after if e['id'] == expediente['id'])
    assert entry['estado'] == 'publicada' and entry['versionProducto'] and entry['versionPoa']
    assert entry['presentadaEn'] == presentada_en
    assert entry['correcciones'][0]['campo'] == 'descripcion'
    assert entry['correcciones'][0]['valorCorregido'] == 'Protocolo de recuperación y escalamiento de incidentes.'
    print('RF029/031/042/043/044: formulario, ventana, observación, corrección autorizada tras cierre, elevación, aprobación y publicación versionada PASS.')
