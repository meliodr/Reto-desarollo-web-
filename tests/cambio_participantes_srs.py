"""RF-020: solicitud de cambio de participantes sobre un producto aprobado y publicado.

Parte del POA que deja `participacion_srs.propuesta_inicial`: la cuenta 15 participa en dos actividades y
la cuenta 12 actúa temporalmente como Directora de Tecnología. Para la sustitución, la cuenta 13 recibe
acceso de Involucrado solo durante la prueba y se restaura al terminar.
"""
from uuid import uuid4

from participacion_srs import AREA_2, EMISOR, INSTITUCION, INVOLUCRADO, sql
from f0_smoke import AREA_1

CUENTA_13 = '30000000-0000-4000-8000-000000000013'
AREA_INACTIVA = '00000000-0000-4000-8000-000000000103'


def propias(api, cuenta, poa):
    return {t['actividadId']: t for t in api(cuenta, '/mis-actividades', 200)[0] if t['poaId'] == poa}


def comprobar(api, ctx):
    path, poa, actividad, otra, persona = ctx['path'], ctx['poa'], ctx['actividad'], ctx['otra'], ctx['persona']
    cambios = path + '/participaciones/cambios'
    retiro = dict(productoId=ctx['producto'], tipo='retirar', saliente=persona, actividades=[otra],
                  justificacion='La persona deja de apoyar los respaldos')

    api('07', cambios, 403, 'POST', retiro)
    api('05', cambios, 422, 'POST', dict(retiro, tipo='reasignar'))
    api('05', cambios, 422, 'POST', dict(retiro, entrante=persona))
    api('05', cambios, 422, 'POST', dict(retiro, justificacion=' '))
    api('05', cambios, 422, 'POST', dict(retiro, actividades=[str(uuid4())]))
    api('05', cambios, 422, 'POST', dict(retiro, saliente={'emisor': EMISOR, 'sujeto': CUENTA_13}))
    api('05', cambios, 409, 'POST', dict(productoId=ctx['producto'], tipo='agregar', entrante=persona, unidadOrigenId=AREA_1,
                                         responsabilidad='Duplicada', avanzar=True, evidenciar=False, actividades=[actividad],
                                         justificacion='Ya participa'))
    api('05', cambios, 404, 'POST', dict(retiro, productoId=str(uuid4())))

    # Rechazo: conserva la participación y exige motivo.
    primera, _ = api('05', cambios, 201, 'POST', retiro)
    assert primera['versionId'] == ctx['version']
    api('05', cambios, 409, 'POST', dict(retiro, actividades=[actividad]))
    assert set(propias(api, 'sinMembresia', poa)) == {actividad, otra}
    decision = cambios + '/' + primera['id'] + '/decision'
    api('05', decision, 403, 'POST', {'aplicar': True})
    api('06', decision, 422, 'POST', {'aplicar': False})
    api('06', decision, 200, 'POST', {'aplicar': False, 'motivo': 'Se mantiene hasta el cierre del trimestre'})
    api('06', decision, 409, 'POST', {'aplicar': True})
    assert set(propias(api, 'sinMembresia', poa)) == {actividad, otra}

    # Retirada por quien la presentó: sin efectos.
    segunda, _ = api('05', cambios, 201, 'POST', retiro)
    api('06', cambios + '/' + segunda['id'] + '/retiro', 403, 'POST', {})
    api('05', cambios + '/' + segunda['id'] + '/retiro', 200, 'POST', {})
    api('05', cambios + '/' + segunda['id'] + '/retiro', 409, 'POST', {})
    api('06', cambios + '/' + segunda['id'] + '/decision', 409, 'POST', {'aplicar': True})

    # Aplicación: la persona deja de ver la actividad retirada.
    tercera, _ = api('05', cambios, 201, 'POST', retiro)
    assert any(t['id'] == tercera['id'] and t['accion'] == 'Decidir cambio de participantes' for t in api('06', '/bandeja', 200)[0])
    api('06', cambios + '/' + tercera['id'] + '/decision', 200, 'POST', {'aplicar': True})
    assert set(propias(api, 'sinMembresia', poa)) == {actividad}

    # Reincorporación desde otra unidad: sin conformidad no se aplica.
    alta = dict(productoId=ctx['producto'], tipo='agregar', entrante=persona, unidadOrigenId=AREA_2,
                responsabilidad='Supervisar respaldos', avanzar=False, evidenciar=True, actividades=[otra],
                justificacion='Vuelve a apoyar los respaldos')
    api('05', cambios, 422, 'POST', dict(alta, unidadOrigenId=AREA_INACTIVA))
    cuarta, _ = api('05', cambios, 201, 'POST', alta)
    api('06', cambios + '/' + cuarta['id'] + '/decision', 409, 'POST', {'aplicar': True})
    assert all(t['id'] != cuarta['id'] for t in api('06', '/bandeja', 200)[0])
    pendiente = next(x for x in api('12', '/conformidades-participacion', 200)[0] if x['id'] == cuarta['id'])
    assert (pendiente['objeto'], pendiente['tipo'], pendiente['justificacion']) == ('cambio', 'agregar', alta['justificacion'])
    api('12', '/conformidades-participacion/cambio/' + cuarta['id'], 200, 'POST', {'conforme': True, 'motivo': 'Disponible'})
    api('06', cambios + '/' + cuarta['id'] + '/decision', 200, 'POST', {'aplicar': True})
    tarea = propias(api, 'sinMembresia', poa)[otra]
    assert (tarea['puedeAvanzar'], tarea['puedeEvidenciar'], tarea['responsabilidad']) == (False, True, 'Supervisar respaldos')

    # Sustitución: sale la cuenta 15 y entra la 13 en la misma actividad y versión.
    sql(f"UPDATE sisplan.membresia SET rol='Involucrado', dependencia_id=NULL "
        f"WHERE sujeto='{CUENTA_13}' AND institucion_id='{INSTITUCION}';")
    try:
        sustitucion = dict(productoId=ctx['producto'], tipo='sustituir', saliente=persona,
                           entrante={'emisor': EMISOR, 'sujeto': CUENTA_13}, unidadOrigenId=AREA_1,
                           responsabilidad='Instalar servidores', avanzar=True, evidenciar=True, actividades=[actividad],
                           justificacion='Reasignación interna')
        quinta, _ = api('05', cambios, 201, 'POST', sustitucion)
        api('06', cambios + '/' + quinta['id'] + '/decision', 200, 'POST', {'aplicar': True})
        assert set(propias(api, 'sinMembresia', poa)) == {otra}
        assert set(propias(api, '13', poa)) == {actividad}

        detalle = api('07', path + '/programacion', 200)[0]
        estados = {c['id']: c['estado'] for c in detalle['cambiosParticipacion']}
        assert estados == {primera['id']: 'rechazada', segunda['id']: 'retirada', tercera['id']: 'aplicada',
                           cuarta['id']: 'aplicada', quinta['id']: 'aplicada'}
        historico = {(p['actividadId'], p['persona']['sujeto']): p['activa'] for p in detalle['participantesVigentes']}
        assert historico == {(actividad, INVOLUCRADO): False, (actividad, CUENTA_13): True, (otra, INVOLUCRADO): True}
        assert all(p['versionId'] == ctx['version'] for p in detalle['participantesVigentes'])
        eventos = {e['referencia'] for e in api('07', '/auditoria', 200)[0] if e['entidad'] == 'poa_participacion_cambio'}
        assert {primera['id'], segunda['id'], tercera['id'], cuarta['id'], quinta['id']} <= eventos
    finally:
        sql(f"UPDATE sisplan.membresia SET rol='ResponsableArea', dependencia_id='{AREA_INACTIVA}' "
            f"WHERE sujeto='{CUENTA_13}' AND institucion_id='{INSTITUCION}';")
    print('RF020: solicitud, rechazo, retirada, aplicación sobre la misma versión, conformidad de otra unidad y sustitución verificados.')
