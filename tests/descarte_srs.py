"""RF-033: descarte de un producto aprobado, resuelto por el Director de Planificación sin la Máxima Autoridad.

Parte del POA 2318 que deja `modificacion_srs`: el producto B tiene ejecución en abril y mayo y la cuenta 15
participa en su actividad b1. Decisión del equipo: sin revisión de Área; la evidencia admite URL o archivo.
"""
import base64
from uuid import uuid4

from participacion_srs import EMISOR, INVOLUCRADO

ANIO = 2318


def comprobar(api, ctx):
    path, poa, B, b1, b3 = ctx['path'], ctx['poa'], ctx['B'], ctx['b1'], ctx['b3']
    descartes = path + '/descartes'
    acta = b'%PDF-1.4 Acta 07-2318: la Direccion discontinua la mesa de ayuda interna'
    solicitud = dict(productoId=B, ventana=f'{ANIO}-04-01', motivo='La mesa de ayuda pasa a un proveedor externo',
                     evidencia=dict(tipo='acta', referencia='Acta 07-2318 de la Dirección General',
                                    archivo=base64.b64encode(acta).decode('ascii')))
    involucrado = lambda: {t['actividadId'] for t in api('sinMembresia', '/mis-actividades', 200)[0] if t['poaId'] == poa}
    assert involucrado() == {b1}

    api('07', descartes, 403, 'POST', solicitud)
    api('05', descartes, 422, 'POST', dict(solicitud, motivo=' '))
    api('05', descartes, 422, 'POST', dict(solicitud, evidencia=dict(solicitud['evidencia'], tipo='video')))
    api('05', descartes, 422, 'POST', dict(solicitud, evidencia=dict(solicitud['evidencia'], tipo='url')))
    api('05', descartes, 422, 'POST', dict(solicitud, evidencia=dict(solicitud['evidencia'], archivo='')))
    api('05', descartes, 422, 'POST', dict(solicitud, ventana=f'{ANIO}-05-01'))
    api('05', descartes, 409, 'POST', dict(solicitud, ventana=f'{ANIO}-07-01'))
    api('05', descartes, 404, 'POST', dict(solicitud, productoId=str(uuid4())))

    from ventanas import fuera_de_ventana
    fuera_de_ventana(api, descartes, solicitud, solicitud['ventana'])
    # RF-032: no coexiste con otra solicitud de cambio del mismo producto.
    mods = path + '/modificaciones'
    vigente_b1 = next(a for a in api('05', mods, 200)[0] if a['estado'] == 'aplicada' and a['productoId'] == B)['actividades'][0]
    ajuste = dict(productoId=B, ventana=f'{ANIO}-04-01', justificacion='Ajuste previo',
                  actividades=[vigente_b1 | {'nombre': 'Atender solicitudes internas'}, ctx['b3_mod']])
    modificacion, _ = api('05', mods, 201, 'POST', ajuste)
    api('05', descartes, 409, 'POST', solicitud)
    api('05', mods + '/' + modificacion['id'] + '/retiro', 200, 'POST', {})

    rechazado, _ = api('05', descartes, 201, 'POST', solicitud)
    api('05', descartes, 409, 'POST', solicitud)
    api('05', mods, 409, 'POST', ajuste)
    decision = descartes + '/' + rechazado['id'] + '/decision'
    for actor in ('05', '06', '08'):
        api(actor, decision, 403, 'POST', {'accion': 'aplicar'})
    assert any(t['id'] == rechazado['id'] and t['accion'] == 'Resolver descarte de producto' for t in api('03', '/bandeja', 200)[0])
    api('03', decision, 422, 'POST', {'accion': 'rechazar'})
    api('03', decision, 200, 'POST', {'accion': 'rechazar', 'motivo': 'Falta la firma del acta'})
    api('03', decision, 409, 'POST', {'accion': 'aplicar'})
    assert involucrado() == {b1}

    retirado, _ = api('05', descartes, 201, 'POST', solicitud)
    api('06', descartes + '/' + retirado['id'] + '/retiro', 403, 'POST', {})
    api('05', descartes + '/' + retirado['id'] + '/retiro', 200, 'POST', {})

    aplicado, _ = api('05', descartes, 201, 'POST', dict(solicitud, evidencia=dict(solicitud['evidencia'], referencia='Acta 07-2318 firmada')))
    item = next(d for d in api('03', descartes, 200)[0] if d['id'] == aplicado['id'])
    resumen = {a['id']: (a['situacion'], a['pendiente']) for a in item['resumen']['actividades']}
    assert resumen == {b1: ('parcial', 5), b3: ('parcial', 1)}, item['resumen']
    assert item['resumen']['metasAfectadas'] == {'unidad': 6} and item['evidencia']['tieneArchivo']
    resultado, _ = api('03', descartes + '/' + aplicado['id'] + '/decision', 200, 'POST', {'accion': 'aplicar', 'motivo': 'Respaldo verificado'})
    api('03', descartes + '/' + aplicado['id'] + '/decision', 409, 'POST', {'accion': 'aplicar'})

    # La versión oficial nueva deja fuera solo el producto descartado; la anterior lo conserva.
    detalle = api('03', path + '/programacion', 200)[0]
    assert next(p for p in detalle['productos'] if p['id'] == B)['estado'] == 'descartado'
    versiones = {}
    for c in detalle['composiciones']:
        if c['poaVersion'] is not None:
            versiones.setdefault(c['poaVersion'], set()).add(c['producto'])
    ultima, anterior = sorted(versiones)[-1], sorted(versiones)[-2]
    assert versiones[ultima] == {'Servicios en la nube'} and versiones[anterior] == {'Servicios en la nube', 'Mesa de ayuda'}
    # El involucrado pierde el acceso; ya no se ejecuta ni se modifica, pero la historia sigue recuperable.
    assert involucrado() == set()
    api('05', path + '/ejecucion/avances', 404, 'POST', dict(actividadId=b1, periodo=f'{ANIO}-06-01', valor=1, resultado='Junio'))
    api('05', mods, 404, 'POST', ajuste)
    api('05', path + '/participaciones/cambios', 409, 'POST', dict(productoId=B, tipo='retirar', saliente={'emisor': EMISOR, 'sujeto': INVOLUCRADO},
                                                                    actividades=[b1], justificacion='Tras descarte'))
    historia = api('07', path + '/ejecucion', 200)[0]['avances']
    assert {(a['actividadId'], a['periodo']) for a in historia} >= {(b1, f'{ANIO}-04-01'), (b1, f'{ANIO}-05-01'), (b3, f'{ANIO}-05-01')}
    archivo, cabeceras = api('07', descartes + '/' + aplicado['id'] + '/archivo', 200)
    assert archivo == acta and cabeceras['Cache-Control'] == 'private, no-store'
    api('12', descartes, 404)
    api('12', descartes + '/' + aplicado['id'] + '/archivo', 404)
    estados = {d['id']: (d['estado'], d['versionPoa'] is not None) for d in api('07', descartes, 200)[0]}
    assert estados == {rechazado['id']: ('rechazada', False), retirado['id']: ('retirada', False), aplicado['id']: ('aplicada', True)}
    assert resultado['versionPoa'] == next(d for d in api('07', descartes, 200)[0] if d['id'] == aplicado['id'])['versionPoa']
    eventos = {e['referencia'] for e in api('07', '/auditoria', 200)[0] if e['entidad'] == 'poa_descarte'}
    assert {rechazado['id'], retirado['id'], aplicado['id']} <= eventos
    from auditoria_versiones_srs import ultimo_cambio
    traza = ultimo_cambio(api, 'poa_descarte', aplicado['id'])
    assert traza['version_producto'] == {'anterior': item['versionBase']['id'], 'nuevo': None}
    assert traza['version_poa']['nuevo'] == resultado['versionPoa']
    assert traza['motivo_decision']['nuevo'] == 'Respaldo verificado'
    rechazo = ultimo_cambio(api, 'poa_descarte', rechazado['id'])
    assert 'version_producto' not in rechazo and 'version_poa' not in rechazo
    print('RF033: descarte con evidencia y resumen de ejecución, rechazo, retirada, aplicación sin Máxima Autoridad e historia recuperable.')
