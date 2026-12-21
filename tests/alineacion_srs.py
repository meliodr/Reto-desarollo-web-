"""RF-034/RF-035/RF-036: alineación de los productos de la matriz POA TI 2026 con el PEI DIGEMAPS.

Usa el POA 2026 que acaba de incorporar poa_excel_confirmacion; cada producto conserva el eje que declara la matriz
(«Eje Estratégico 4: Desarrollo Y Fortalecimiento Organizacional»), y el PEI cargado desde su matriz original lo llama
«Fortalecimiento y desarrollo organizacional». El sistema sugiere la equivalencia y no la asigna.
"""
from hashlib import sha256
import json
from urllib.request import Request, urlopen
import uuid

from f0_smoke import A

from participacion_srs import sql

ETIQUETA_PEI = 'Fortalecimiento y desarrollo organizacional'


def modulo_pei(activo):
    sql(f"UPDATE sisplan.institucion SET pei_habilitado={'true' if activo else 'false'} "
        "WHERE id='00000000-0000-4000-8000-000000000001';")


def incorporar_original(api, pei, base, token, archivo):
    libro = archivo.read_bytes()
    assert sha256(libro).hexdigest() == 'afb42c7240fea036b27d03e100a0f7fab678da177120409af386efeaffc033f8', 'Cambió la matriz PEI de referencia'
    ruta = f"/peis/{pei['id']}/excel"
    req = Request(base + ruta, data=libro, headers={
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Authorization': 'Bearer ' + token, 'X-Institucion-Id': A})
    with urlopen(req, timeout=25) as respuesta:
        carga = json.load(respuesta)
    assert not carga['confirmada'] and not carga['revision']['incidencias']
    filas = carga['revision']['objetivos']
    assert len(filas) == 20 and len({o['eje'] for o in filas}) == 6
    destino = f"{ruta}/{carga['id']}/confirmar"
    resultado, _ = api('04', destino, 200, 'POST', {'objetivos': filas})
    assert resultado == {'ejes': 6, 'objetivos': 20, 'indicadores': 20}
    assert api('04', ruta, 200)[0]['confirmada']


def publicar_pei(api, inicio=2026, matriz=None):
    pei, cabecera = api('04', '/peis', 201, 'POST', {
        'nombre': f'PEI DIGEMAPS {inicio} a {inicio + 3} para alineación', 'tipo': 'ordinario', 'fechaInicio': f'{inicio}-01-01',
        'fechaFin': f'{inicio + 3}-12-31', 'mision': 'Proteger la salud.', 'vision': 'Regulación confiable.', 'valores': 'Servicio.'})
    if matriz:
        incorporar_original(api, pei, *matriz)
    else:
        api('04', f"/peis/{pei['id']}/catalogo-digemaps", 201, 'POST', {})
    version, etiqueta = f"/pei-versiones/{pei['versionId']}", cabecera['ETag']
    for accion, actor in (('enviar', '04'), ('revisar', '03'), ('aprobar', '08'), ('publicar', '03')):
        etiqueta = api(actor, version + '/transiciones', 200, 'POST', {'accion': accion, 'motivo': None}, etiqueta)[1]['ETag']
    return pei['versionId']


def comprobar(api, path, base, token, archivo):
    modulo_pei(True)
    try:
        return recorrido(api, path, (base, token, archivo))
    finally:
        modulo_pei(False)


def recorrido(api, path, matriz):
    base = path + '/alineacion'
    productos = api('04', path + '/programacion', 200)[0]['productos']
    p1, p2, p3, p4 = (p['id'] for p in productos[:4])

    # Un POA autónomo no tiene alineación pendiente ni queda bloqueado por ella.
    assert api('04', base, 200)[0] == {'peiVersionId': None, 'ejes': [], 'productos': []}
    api('05', f'{base}/{p1}/vinculo', 409, 'POST', {'ejeId': str(uuid.uuid4())})

    version = publicar_pei(api, matriz=matriz)
    etag = api('04', path + '/programacion', 200)[1]['ETag']
    api('04', path + '/pei', 200, 'PUT', {'peiVersionId': version}, etag)

    vista = api('04', base, 200)[0]
    assert vista['peiVersionId'] == version and len(vista['ejes']) == 6
    eje = {e['orden']: e for e in vista['ejes']}
    fortalecimiento, tecnologia, conduccion = eje[4], eje[6], eje[1]
    assert fortalecimiento['nombre'] == ETIQUETA_PEI
    # En el libro, cada eje reinicia la numeración de objetivos.
    obj = {(e['orden'], o['codigo']): o['id'] for e in vista['ejes'] for o in e['objetivos']}
    assert len(obj) == 20 and len(productos) == 11
    filas = {p['productoId']: p for p in vista['productos']}
    assert set(filas) == {p['id'] for p in productos}
    declarados = {p['ejeDeclarado'] for p in filas.values()}
    assert 'Eje Estratégico 4: Desarrollo Y Fortalecimiento Organizacional' in declarados, declarados
    con_eje = [p for p in filas.values() if p['ejeDeclarado']]
    for p in filas.values():
        # RF-035: sin eje vinculado; la equivalencia se sugiere sin asignarse.
        assert (p['ejeId'], [h['codigo'] for h in p['hallazgos']], p['pendiente']) == (None, ['sin_eje'], True)
    for p in con_eje:
        sugerida = p['sugerencias'][0]
        assert sugerida['ejeId'] == fortalecimiento['id'], p['sugerencias']
        assert 'mismas palabras' in sugerida['motivo'] and 'eje número 4' in sugerida['motivo']
    tareas = [t for t in api('03', '/bandeja', 200)[0] if t['accion'] == 'Resolver alineación PEI–POA']
    assert {t['id'] for t in tareas} >= set(filas)

    # RF-034: el responsable relaciona con referencias activas de la versión del PEI del POA.
    api('05', f'{base}/{p1}/vinculo', 422, 'POST', {})
    api('05', f'{base}/{p1}/vinculo', 422, 'POST', {'ejeId': str(uuid.uuid4())})
    api('05', f'{base}/{p1}/vinculo', 422, 'POST', {'ejeId': fortalecimiento['id'], 'objetivoId': obj[1, '4']})
    api('07', f'{base}/{p1}/vinculo', 403, 'POST', {'ejeId': fortalecimiento['id']})
    api('05', f'{base}/{p1}/vinculo', 201, 'POST', {'ejeId': fortalecimiento['id'], 'objetivoId': obj[4, '1']})
    fila = lambda producto: next(p for p in api('04', base, 200)[0]['productos'] if p['productoId'] == producto)
    uno = fila(p1)
    assert (uno['ejeId'], uno['objetivoId'], uno['hallazgos'], uno['pendiente']) == (fortalecimiento['id'], obj[4, '1'], [], False)

    # RF-035: una referencia que deja de estar activa vuelve a quedar por revisar.
    sql(f"UPDATE sisplan.objetivo SET activo=false WHERE id='{obj[4, '1']}';")
    try:
        assert [h['codigo'] for h in fila(p1)['hallazgos']] == ['objetivo_inactivo'] and fila(p1)['pendiente']
        api('05', f'{base}/{p2}/vinculo', 422, 'POST', {'ejeId': fortalecimiento['id'], 'objetivoId': obj[4, '1']})
    finally:
        sql(f"UPDATE sisplan.objetivo SET activo=true WHERE id='{obj[4, '1']}';")
    assert not fila(p1)['pendiente']

    # Denominación distinta: Planificación confirma la equivalencia con constancia; el vínculo no cambia.
    api('05', f'{base}/{p2}/vinculo', 201, 'POST', {'ejeId': tecnologia['id']})
    dos = fila(p2)
    assert [h['codigo'] for h in dos['hallazgos']] == ['denominacion_distinta'] and dos['pendiente']
    assert dos['sugerencias'][0]['ejeId'] == fortalecimiento['id']
    decision = {'resolucion': 'equivalencia_confirmada', 'motivo': 'El área usa el nombre del eje del PEI anterior.'}
    api('05', f'{base}/{p2}/resolucion', 403, 'POST', decision)
    api('04', f'{base}/{p2}/resolucion', 422, 'POST', {**decision, 'resolucion': 'asignar'})
    api('04', f'{base}/{p2}/resolucion', 422, 'POST', {**decision, 'motivo': ' '})
    api('04', f'{base}/{p2}/resolucion', 422, 'POST', {**decision, 'ejeId': fortalecimiento['id']})
    api('04', f'{base}/{p2}/resolucion', 200, 'POST', decision)
    api('03', f'{base}/{p2}/resolucion', 409, 'POST', decision)
    dos = fila(p2)
    assert (dos['ejeId'], dos['resolucion'], dos['pendiente']) == (tecnologia['id'], 'equivalencia_confirmada', False)
    assert [(h['tipo'], h['resolucion']) for h in dos['historial']] == [('resolucion', 'equivalencia_confirmada'), ('vinculo', None)]
    assert [x['codigo'] for x in dos['historial'][0]['hallazgos']] == ['denominacion_distinta']

    # Corrección: Planificación fija el eje y el objetivo correctos sin otra versión oficial.
    correccion = {'resolucion': 'corregido', 'motivo': 'Corresponde al eje 4 del PEI.', 'ejeId': fortalecimiento['id']}
    api('03', f'{base}/{p3}/resolucion', 422, 'POST', {**correccion, 'ejeId': None})
    api('03', f'{base}/{p3}/resolucion', 422, 'POST', {**correccion, 'objetivoId': obj[6, '1']})
    api('03', f'{base}/{p3}/resolucion', 200, 'POST', {**correccion, 'objetivoId': obj[4, '2']})
    tres = fila(p3)
    assert (tres['ejeId'], tres['objetivoId'], tres['resolucion'], tres['pendiente']) == (fortalecimiento['id'], obj[4, '2'], 'corregido', False)
    assert tres['hallazgos'] == []

    # Sin correspondencia: queda la constancia y el producto sigue sin eje.
    api('03', f'{base}/{p4}/resolucion', 200, 'POST', {'resolucion': 'sin_correspondencia', 'motivo': 'Producto operativo sin eje.'})
    cuatro = fila(p4)
    assert (cuatro['ejeId'], cuatro['resolucion'], cuatro['pendiente']) == (None, 'sin_correspondencia', False)

    # Un vínculo posterior reabre la revisión; nada de esto crea versiones ni cambia el flujo de los productos.
    api('05', f'{base}/{p3}/vinculo', 201, 'POST', {'ejeId': conduccion['id']})
    assert fila(p3)['pendiente'] and fila(p3)['resolucion'] == 'corregido'
    assert api('04', path + '/programacion', 200)[0]['productos'] == productos
    pendientes = {t['id'] for t in api('03', '/bandeja', 200)[0] if t['accion'] == 'Resolver alineación PEI–POA'}
    assert p3 in pendientes and not {p1, p2, p4} & pendientes
    constancias = {h['id'] for p in api('04', base, 200)[0]['productos'] for h in p['historial']}
    assert len(constancias) == 6
    assert constancias <= {e['referencia'] for e in api('07', '/auditoria', 200)[0] if e['entidad'] == 'poa_alineacion'}
    print('RF061/062: matrices originales coordinadas con 11 productos y 20 objetivos en 6 ejes.')
    print('RF034-036: alineación con el PEI vinculado, referencias activas, equivalencia sugerida sin asignar, '
          'resoluciones con constancia y POA autónomo sin bloqueo.')
