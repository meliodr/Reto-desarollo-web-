"""RF-015: cambio estratégico justificado sobre el flujo de versiones del PEI.

Planificación abre la solicitud con una versión borrador; solo pasa a la Máxima Autoridad dentro de la ventana de
solicitudes; la Máxima Autoridad aprueba o rechaza en firme; Planificación aplica (publica) aunque la ventana haya
cerrado y, hasta entonces, rige la versión oficial anterior. Usa el PEI 2340–2343 y el POA 2340; no se solapa con los PEI de las demás pruebas.
"""
import os

from f0_smoke import AREA_1, B
from ventanas import abrir_ventana, ventana_solicitudes

PRIMERO, SEGUNDO = '2340-01-01', '2340-04-01'


def transicion(api, version, accion, actor, etiqueta, esperado=200, motivo=None):
    return api(actor, f'/pei-versiones/{version}/transiciones', esperado, 'POST', {'accion': accion, 'motivo': motivo}, etiqueta)[1].get('ETag')


def oficial(api, pei):
    return next(p for p in api('07', '/peis?oficiales=true', 200)[0] if p['id'] == pei)


def comprobar(api):
    assert os.environ.get('SISPLAN_CI_DESECHABLE') == '1', 'Usa únicamente la base desechable de pruebas'
    pei, cabecera = api('04', '/peis', 201, 'POST', {
        'nombre': 'PEI 2340 a 2343 con cambio estratégico', 'tipo': 'ordinario', 'fechaInicio': '2340-01-01',
        'fechaFin': '2343-12-31', 'mision': 'Proteger la salud.', 'vision': 'Regulación confiable.', 'valores': 'Servicio.'})
    api('04', f"/peis/{pei['id']}/catalogo-digemaps", 201, 'POST', {})
    etiqueta = cabecera['ETag']
    for accion, actor in (('enviar', '04'), ('revisar', '03'), ('aprobar', '08')):
        etiqueta = transicion(api, pei['versionId'], accion, actor, etiqueta)
    vigente_tag = transicion(api, pei['versionId'], 'publicar', '03', etiqueta)
    v1 = pei['versionId']
    raiz, cambios, versiones = f"/peis/{pei['id']}", f"/peis/{pei['id']}/cambios", f"/peis/{pei['id']}/versiones"
    mapa_original = raiz + '/mapa?versionId=' + v1
    original = api('07', mapa_original, 200)[0]

    # Un POA vinculado con un producto alineado al eje que la propuesta desactivará.
    poa, _ = api('04', '/poas', 201, 'POST', {'anio': 2340, 'peiId': pei['id'], 'dependenciaId': AREA_1})
    ruta_poa = '/poas/' + poa['id']
    tag = api('05', ruta_poa + '/programacion', 200)[1]['ETag']
    producto, _ = api('05', ruta_poa + '/productos', 201, 'POST', {'nombre': 'Gobierno de datos'}, tag)
    alineacion = api('05', ruta_poa + '/alineacion', 200)[0]
    conduccion = next(e for e in alineacion['ejes'] if e['orden'] == 1)
    api('05', f"{ruta_poa}/alineacion/{producto['id']}/vinculo", 201, 'POST',
        {'ejeId': conduccion['id'], 'objetivoId': conduccion['objetivos'][0]['id']})

    # La solicitud exige justificación, ventana dentro de la vigencia, elementos afectados y evidencia.
    solicitud = {'motivo': 'La conducción pasa a la nueva Dirección de Regulación.', 'ventana': SEGUNDO,
                 'elementos': 'Eje Conducción y denominación del eje de atención.',
                 'evidencia': {'tipo': 'acta', 'referencia': 'Acta del Consejo 2340-03'}}
    api('04', versiones, 422, 'POST', {'motivo': solicitud['motivo']}, vigente_tag)
    for campo, valor in (('ventana', '2340-02-01'), ('ventana', '2350-01-01'), ('elementos', ' '),
                         ('evidencia', {'tipo': 'audio', 'referencia': 'x'}), ('evidencia', {'tipo': 'acta', 'referencia': ''})):
        errores = api('04', versiones, 422, 'POST', {**solicitud, campo: valor}, vigente_tag)[0]['errors']
        assert campo in errores, (campo, errores)
    api('08', versiones, 403, 'POST', solicitud, vigente_tag)
    propuesta, cabecera = api('04', versiones, 201, 'POST', solicitud, vigente_tag)
    api('04', versiones, 409, 'POST', solicitud, vigente_tag)
    v2, etiqueta = propuesta['versionId'], cabecera['ETag']

    # La propuesta cambia el mapa; la versión vigente no se toca.
    ejes = f'{raiz}/ejes'
    borrador = {e['nombre']: e for e in api('04', ejes, 200)[0]}
    for nombre, cambio in (('Conducción', {'activo': False}), ('Atención al usuario', {'nombre': 'Atención a la ciudadanía'})):
        eje, h = api('04', f"{ejes}/{borrador[nombre]['id']}", 200)
        api('04', f"{ejes}/{eje['id']}", 200, 'PUT', {**eje, **cambio}, h['ETag'])
    etiqueta = api('04', f'/pei-versiones/{v2}', 200)[1]['ETag']
    cambio, = api('07', cambios, 200)[0]
    assert (cambio['versionVigente']['id'], cambio['versionPropuesta']['id'], cambio['versionPropuesta']['estado']) == (v1, v2, 'borrador')
    from auditoria_versiones_srs import ultimo_cambio
    traza = ultimo_cambio(api, 'pei_cambio', cambio['id'])
    assert traza['version_vigente']['nuevo'] == v1 and traza['version_propuesta']['nuevo'] == v2
    assert traza['justificacion']['nuevo'] == solicitud['motivo']
    assert (cambio['ventana'], cambio['ventanaAbierta'], cambio['justificacion']) == (SEGUNDO, False, solicitud['motivo'])
    assert cambio['elementos'] == solicitud['elementos'] and cambio['evidencia'] == solicitud['evidencia']
    api('10', cambios, 404, institution=B)
    diferencias = {(d['elemento'], d['clave'], d['cambio']) for d in cambio['diferencias']}
    assert ('eje', '1', 'desactivado') in diferencias and ('eje', '3', 'renombrado') in diferencias, diferencias
    assert not any(d['elemento'] == 'objetivo' for d in cambio['diferencias'])
    estado_poa = next(p for p in api('04', '/poas', 200)[0] if p['id'] == poa['id'])['estado']
    assert cambio['efectosPoa'] == [{'poaId': poa['id'], 'anio': 2340, 'estado': estado_poa, 'productosAfectados': 1}]
    assert oficial(api, pei['id'])['versionId'] == v1
    assert api('07', mapa_original, 200)[0] == original

    # Solo pasa a la Máxima Autoridad con la ventana abierta; la Máxima Autoridad rechaza en firme.
    etiqueta = transicion(api, v2, 'enviar', '04', etiqueta)
    transicion(api, v2, 'revisar', '03', etiqueta, 409)
    abrir_ventana(SEGUNDO)
    etiqueta = transicion(api, v2, 'revisar', '03', etiqueta)
    assert api('08', f'/pei-versiones/{v2}/transiciones', 200)[0]['acciones'] == ['aprobar', 'devolver', 'rechazar']
    transicion(api, v2, 'rechazar', '08', etiqueta, 422)
    transicion(api, v2, 'rechazar', '03', etiqueta, 403, 'No corresponde.')
    transicion(api, v2, 'rechazar', '08', etiqueta, motivo='La reorganización no está aprobada por ley.')
    assert api('08', f'/pei-versiones/{v2}/transiciones', 200)[0]['acciones'] == []
    cambio, = api('07', cambios, 200)[0]
    assert (cambio['versionPropuesta']['estado'], cambio['motivoRechazo']) == ('rechazado', 'La reorganización no está aprobada por ley.')
    actual, cabecera = api('07', raiz, 200)
    assert (actual['versionId'], actual['estado']) == (v1, 'publicado') and cabecera['ETag'] == vigente_tag
    assert api('07', f'/pei-versiones/{v1}/transiciones', 200)[0]['acciones'] == []
    assert api('07', mapa_original, 200)[0] == original

    # Tras el rechazo se puede abrir otra solicitud sobre la misma versión vigente.
    nueva = {**solicitud, 'ventana': PRIMERO, 'motivo': 'Renombrar el eje de atención.', 'elementos': 'Eje Atención al usuario.'}
    propuesta, cabecera = api('04', versiones, 201, 'POST', nueva, vigente_tag)
    v3 = propuesta['versionId']
    assert [(v['numero'], v['estado']) for v in api('07', versiones, 200)[0]] == [(3, 'borrador'), (2, 'rechazado'), (1, 'publicado')]
    eje, h = api('04', f"{ejes}/{next(e['id'] for e in api('04', ejes, 200)[0] if e['nombre'] == 'Atención al usuario')}", 200)
    api('04', f"{ejes}/{eje['id']}", 200, 'PUT', {**eje, 'nombre': 'Atención a la ciudadanía'}, h['ETag'])
    etiqueta = transicion(api, v3, 'enviar', '04', api('04', f'/pei-versiones/{v3}', 200)[1]['ETag'])
    abrir_ventana(PRIMERO)
    ventana_solicitudes(PRIMERO, False)
    transicion(api, v3, 'revisar', '03', etiqueta, 409)
    ventana_solicitudes(PRIMERO, True)
    etiqueta = transicion(api, v3, 'revisar', '03', etiqueta)
    etiqueta = transicion(api, v3, 'aprobar', '08', etiqueta)

    # Aprobado no es aplicado: rige la versión anterior hasta que Planificación publica, aun con la ventana cerrada.
    ventana_solicitudes(PRIMERO, False)
    assert oficial(api, pei['id'])['versionId'] == v1
    assert api('07', f'/pei-versiones/{v3}', 200)[0]['estado'] == 'aprobado'
    assert api('07', mapa_original, 200)[0] == original
    transicion(api, v3, 'publicar', '08', etiqueta, 403)
    transicion(api, v3, 'publicar', '03', etiqueta)
    assert oficial(api, pei['id'])['versionId'] == v3
    assert api('07', mapa_original, 200)[0] == original
    assert [(v['numero'], v['estado']) for v in api('07', versiones, 200)[0]] == [(3, 'publicado'), (2, 'rechazado'), (1, 'publicado')]
    ultimo = api('07', cambios, 200)[0][0]
    assert (ultimo['versionPropuesta']['estado'], ultimo['ventanaAbierta']) == ('publicado', False)
    assert [(d['elemento'], d['clave'], d['cambio']) for d in ultimo['diferencias']] == [('eje', '3', 'renombrado')]
    assert ultimo['efectosPoa'][0]['productosAfectados'] == 0

    # El POA conserva su versión del PEI y Planificación ve el vínculo por revisar (RF-035).
    producto_alineado = next(p for p in api('04', ruta_poa + '/alineacion', 200)[0]['productos'] if p['productoId'] == producto['id'])
    assert [h['codigo'] for h in producto_alineado['hallazgos']] == ['version_posterior']
    assert next(p for p in api('04', '/poas', 200)[0] if p['id'] == poa['id'])['peiVersionId'] == v1
    auditados = {e['entidad'] for e in api('07', '/auditoria', 200)[0]}
    assert 'pei_cambio' in auditados
    print('RF015/016 PASS: cambio justificado con respaldo, diferencias y efectos en POA; ventana para elevar, '
          'rechazo en firme, aplicación tras la ventana, mapa histórico intacto y aislamiento institucional.')
