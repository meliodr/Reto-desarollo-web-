"""RF-029/RF-030/RF-031/RF-032: modificación ordinaria de productos aprobados en un POA publicado.

Decisiones del equipo: revisa el Director de Área y aprueba y aplica el Director de Planificación; solo se
modifican actividades desde la ventana, sin tocar ejecución reconocida. La ventana del segundo trimestre de
2318 se provisiona con SQL, como en la prueba de reprogramación. La cuenta 15 participa como Involucrado.
"""
from uuid import uuid4

from f0_smoke import AREA_1
from participacion_srs import EMISOR, INVOLUCRADO, sql

ANIO = 2318


def act(ident, nombre, meta, meses, responsable, regla='acumulativa'):
    return dict(id=ident, nombre=nombre, meta=meta, unidad='unidad', responsable=responsable,
                inicio=f'{ANIO}-01-01', fin=f'{ANIO}-12-31', meses=meses, regla=regla)


def comprobar(api):
    sql(f"""INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes)
        VALUES(gen_random_uuid(),'{ANIO}-04-01','UTC','{{}}',current_date-1,current_date,now()+interval '1 day',now()-interval '1 day',now()+interval '1 day');
        INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='{ANIO}-04-01';""")
    poa, _ = api('05', '/poas', 201, 'POST', {'anio': ANIO, 'dependenciaId': AREA_1})
    path = '/poas/' + poa['id']
    data, h = api('05', path + '/programacion', 200); tag = h['ETag']
    yo = api('05', '/sesion', 200)[0]['actor']['sujeto']
    resp = next(r for r in data['responsables'] if r['sujeto'] == yo)
    persona = {'emisor': EMISOR, 'sujeto': INVOLUCRADO}
    A, h = api('05', path + '/productos', 201, 'POST', {'nombre': 'Servicios en la nube'}, tag); tag = h['ETag']
    B, h = api('05', path + '/productos', 201, 'POST', {'nombre': 'Mesa de ayuda'}, tag); tag = h['ETag']
    a1, b1, b2, b3 = (str(uuid4()) for _ in range(4))
    base = {
        a1: (A, act(a1, 'Migrar servicios', '3', [None] * 3 + ['1', '1', '1'] + [None] * 6, resp)),
        b1: (B, act(b1, 'Atender solicitudes', '6', ['1', None, None, '2', '1', '1', '1'] + [None] * 5, resp)),
        b2: (B, act(b2, 'Encuesta de satisfacción', '1', [None] * 6 + ['1'] + [None] * 5, resp)),
    }
    for ident, (producto, a) in base.items():
        _, h = api('05', path + '/actividades/' + ident, 200, 'PUT', {
            'productoId': producto['id'], 'nombre': a['nombre'], 'meta': a['meta'], 'unidad': 'unidad', 'responsable': resp,
            'inicio': a['inicio'], 'fin': a['fin'], 'meses': a['meses']}, tag); tag = h['ETag']
    _, h = api('05', path + '/participaciones', 201, 'POST', dict(actividadId=b1, **persona, responsabilidad='Atender el primer nivel',
                                                                  avanzar=True, evidenciar=False, unidadOrigenId=AREA_1), tag); tag = h['ETag']
    # RF-058 compara las publicaciones de dos ejes tras el descarte de B.
    from alineacion_srs import modulo_pei, publicar_pei
    modulo_pei(True)
    try:
        version_pei = publicar_pei(api, 2316)
        api('04', path + '/pei', 200, 'PUT', {'peiVersionId': version_pei}, tag)
        ejes = api('04', path + '/alineacion', 200)[0]['ejes'][:2]
        for producto, eje in zip((A, B), ejes, strict=True):
            api('05', f"{path}/alineacion/{producto['id']}/vinculo", 201, 'POST', {'ejeId': eje['id']})
    finally:
        modulo_pei(False)
    versiones = []
    from formulacion_srs import completar_ficha
    for producto in (A, B):
        tag = completar_ficha(api, path, producto['id'])
        flujo = path + '/productos/' + producto['id'] + '/transiciones'
        for actor, accion in [('05', 'remitir'), ('06', 'elevar'), ('03', 'aprobar_tecnico')]:
            _, h = api(actor, flujo, 200, 'POST', {'accion': accion}, tag); tag = h['ETag']
        versiones.append(next(p['versionId'] for p in api('03', path + '/programacion', 200)[0]['productos'] if p['id'] == producto['id']))
    _, h = api('05', path + '/transiciones', 200, 'POST', {'accion': 'enviar', 'versiones': versiones}, tag); tag = h['ETag']
    _, h = api('06', path + '/transiciones', 200, 'POST', {'accion': 'aprobar_area'}, tag); tag = h['ETag']
    for accion, actor in [('consolidar', '03'), ('aprobar', '08'), ('publicar', '03')]:
        _, h = api(actor, path + '/transiciones', 200, 'POST', {'accion': accion}, tag); tag = h['ETag']
    involucrado = lambda: {t['actividadId'] for t in api('sinMembresia', '/mis-actividades', 200)[0] if t['poaId'] == poa['id']}
    assert involucrado() == {b1}
    avance = path + '/ejecucion/avances'
    api('05', avance, 201, 'POST', dict(actividadId=b1, periodo=f'{ANIO}-04-01', valor=2, resultado='Solicitudes de abril atendidas'))

    mods = path + '/modificaciones'
    b1_mod = act(b1, 'Atender solicitudes', '8', ['1', None, None, '2', '3', '1', '1'] + [None] * 5, resp)
    b3_new = act(b3, 'Base de conocimiento', '2', [None] * 4 + ['1'] + [None] * 2 + ['1'] + [None] * 4, resp)
    m1 = dict(productoId=B['id'], ventana=f'{ANIO}-04-01', actividades=[b1_mod, b3_new],
              justificacion='Se reemplaza la encuesta por una base de conocimiento')
    b1_base, b2_base = base[b1][1], base[b2][1]

    from ventanas import fuera_de_ventana
    fuera_de_ventana(api, mods, m1, m1['ventana'])
    # RF-029: autoridad, ventana, meses pasados, ejecución reconocida, exclusión con ejecución y propuesta sin cambios.
    api('07', mods, 403, 'POST', m1)
    api('05', mods, 422, 'POST', dict(m1, justificacion=' '))
    api('05', mods, 422, 'POST', dict(m1, ventana=f'{ANIO}-04-15'))
    api('05', mods, 422, 'POST', dict(m1, ventana=f'{ANIO - 1}-04-01'))
    api('05', mods, 409, 'POST', dict(m1, ventana=f'{ANIO}-07-01'))
    api('05', mods, 404, 'POST', dict(m1, productoId=str(uuid4())))
    api('05', mods, 422, 'POST', dict(m1, actividades=[dict(b1_mod, meta='9', meses=['2'] + b1_mod['meses'][1:]), b3_new]))
    api('05', mods, 422, 'POST', dict(m1, actividades=[dict(b1_mod, meta='7', meses=b1_mod['meses'][:3] + ['1'] + b1_mod['meses'][4:]), b3_new]))
    api('05', mods, 422, 'POST', dict(m1, actividades=[b2_base]))
    api('05', mods, 422, 'POST', dict(m1, actividades=[b1_base, b2_base]))
    api('05', mods, 422, 'POST', dict(m1, actividades=[dict(b1_mod, regla='valor_final', meta='1'), b3_new]))
    api('05', mods, 409, 'POST', dict(m1, actividades=[b1_mod, dict(b3_new, id=a1)]))
    primera, _ = api('05', mods, 201, 'POST', m1)
    api('05', mods, 409, 'POST', dict(m1, justificacion='Otra solicitud para el mismo producto'))
    api('12', mods, 404)

    # RF-032: durante el trámite sigue el registro ordinario de ejecución.
    api('05', avance, 201, 'POST', dict(actividadId=b1, periodo=f'{ANIO}-05-01', valor=1, resultado='Solicitudes de mayo atendidas'))

    # Revisión de Área con observación y nueva presentación del solicitante.
    decision = mods + '/' + primera['id'] + '/decision'
    api('06', decision, 422, 'POST', {'accion': 'observar'})
    api('06', decision, 200, 'POST', {'accion': 'observar', 'motivo': 'Detallar el alcance de la base de conocimiento'})
    api('03', decision, 409, 'POST', {'accion': 'aplicar'})
    assert any(t['id'] == primera['id'] and t['accion'] == 'Corregir modificación observada' for t in api('05', '/bandeja', 200)[0])
    m1['justificacion'] = 'La base de conocimiento cubrirá las preguntas frecuentes de primer nivel'
    api('07', mods + '/' + primera['id'], 403, 'PUT', m1)
    from ventanas import ventana_solicitudes
    ventana_solicitudes(m1['ventana'], False)
    api('05', mods + '/' + primera['id'], 409, 'PUT', m1)
    ventana_solicitudes(m1['ventana'], True)
    api('05', mods + '/' + primera['id'], 200, 'PUT', m1)
    assert any(t['id'] == primera['id'] and t['accion'] == 'Revisar modificación de producto' for t in api('06', '/bandeja', 200)[0])
    api('05', decision, 403, 'POST', {'accion': 'remitir'})
    api('06', decision, 200, 'POST', {'accion': 'remitir'})
    api('06', decision, 403, 'POST', {'accion': 'aplicar'})
    assert any(t['id'] == primera['id'] and t['accion'] == 'Aplicar modificación de producto' for t in api('03', '/bandeja', 200)[0])

    # Un cambio en otro producto se aplica antes y ambos se preservan (RF-032).
    a1_mod = act(a1, 'Migrar servicios', '4', [None] * 3 + ['1', '1', '2'] + [None] * 6, resp)
    segunda, _ = api('05', mods, 201, 'POST', dict(productoId=A['id'], ventana=f'{ANIO}-04-01', actividades=[a1_mod],
                                                    justificacion='Se suma un servicio a la migración de junio'))
    api('06', mods + '/' + segunda['id'] + '/decision', 200, 'POST', {'accion': 'remitir'})
    aplicada_a, _ = api('03', mods + '/' + segunda['id'] + '/decision', 200, 'POST', {'accion': 'aplicar', 'motivo': 'Conforme'})
    ventana_solicitudes(m1['ventana'], False)
    aplicada_b, _ = api('03', decision, 200, 'POST', {'accion': 'aplicar'})
    ventana_solicitudes(m1['ventana'], True)
    api('03', decision, 409, 'POST', {'accion': 'aplicar'})
    assert aplicada_a['versionPoa'] != aplicada_b['versionPoa']

    # RF-031: cada versión oficial conserva su composición; solo cambia el producto modificado.
    detalle = api('03', path + '/programacion', 200)[0]
    composiciones = {}
    for c in detalle['composiciones']:
        if c['poaVersion'] is not None:
            composiciones.setdefault(c['poaVersion'], set()).add((c['producto'], c['numero']))
    ultimas = [composiciones[n] for n in sorted(composiciones)[-3:]]
    assert ultimas == [{('Servicios en la nube', 1), ('Mesa de ayuda', 1)}, {('Servicios en la nube', 2), ('Mesa de ayuda', 1)},
                       {('Servicios en la nube', 2), ('Mesa de ayuda', 2)}], composiciones
    actividades = {a['id']: a for a in detalle['actividades']}
    assert actividades[b2]['excluida'] and not actividades[b3]['excluida'] and not actividades[b1]['excluida']
    assert actividades[b1]['meses'][4] == '3' and actividades[b3]['meses'][4] == '1' and actividades[a1]['meses'][5] == '2'
    # El involucrado conserva su actividad en la versión nueva; la actividad nueva admite ejecución y la excluida no.
    assert involucrado() == {b1}
    api('05', avance, 201, 'POST', dict(actividadId=b3, periodo=f'{ANIO}-05-01', valor=1, resultado='Primeros artículos publicados'))
    api('05', avance, 404, 'POST', dict(actividadId=b2, periodo=f'{ANIO}-06-01', valor=0, resultado='Excluida',
                                         desviacion='Excluida por modificación'))

    # Retirada y rechazo no producen efectos oficiales.
    otra = dict(productoId=A['id'], ventana=f'{ANIO}-04-01', actividades=[dict(a1_mod, nombre='Migrar servicios críticos')],
                justificacion='Renombrar la actividad')
    retirada, _ = api('05', mods, 201, 'POST', otra)
    api('06', mods + '/' + retirada['id'] + '/retiro', 403, 'POST', {})
    api('05', mods + '/' + retirada['id'] + '/retiro', 200, 'POST', {})
    api('05', mods + '/' + retirada['id'] + '/retiro', 409, 'POST', {})
    rechazada, _ = api('05', mods, 201, 'POST', otra)
    api('06', mods + '/' + rechazada['id'] + '/decision', 200, 'POST', {'accion': 'rechazar', 'motivo': 'El nombre vigente es suficiente'})
    assert next(a for a in api('03', path + '/programacion', 200)[0]['actividades'] if a['id'] == a1)['nombre'] == 'Migrar servicios'

    # RF-032: si otra decisión cambia la base, no se aplica; el solicitante actualiza su propuesta y se vuelve a comprobar.
    tercera, _ = api('05', mods, 201, 'POST', dict(productoId=B['id'], ventana=f'{ANIO}-04-01',
                                                   actividades=[b1_mod, dict(b3_new, nombre='Base de conocimiento interna')],
                                                   justificacion='Precisar el nombre de la base'))
    api('06', mods + '/' + tercera['id'] + '/decision', 200, 'POST', {'accion': 'remitir'})
    reprogramaciones = path + '/reprogramaciones'
    rep, _ = api('05', reprogramaciones, 201, 'POST', dict(actividadId=b1, origen=f'{ANIO}-06-01', destino=f'{ANIO}-07-01',
                                                            cantidad=1, motivo='La atención de junio pasa a julio'))
    for actor, accion in [('03', 'remitir'), ('08', 'aprobar'), ('03', 'aplicar')]:
        decision_rep, _ = api(actor, reprogramaciones + '/' + rep['id'] + '/decision', 200, 'POST', {'accion': accion, 'motivo': accion})
    assert involucrado() == {b1}
    api('03', mods + '/' + tercera['id'] + '/decision', 409, 'POST', {'accion': 'aplicar'})
    vigente = next(a for a in api('05', path + '/programacion', 200)[0]['actividades'] if a['id'] == b1)
    actualizada = dict(productoId=B['id'], ventana=f'{ANIO}-04-01',
                       actividades=[dict(b1_mod, meta=vigente['meta'], meses=vigente['meses']), dict(b3_new, nombre='Base de conocimiento interna')],
                       justificacion='Precisar el nombre de la base sobre la versión reprogramada')
    api('05', mods + '/' + tercera['id'], 200, 'PUT', actualizada)
    api('06', mods + '/' + tercera['id'] + '/decision', 200, 'POST', {'accion': 'remitir'})
    api('03', mods + '/' + tercera['id'] + '/decision', 200, 'POST', {'accion': 'aplicar'})
    final = api('03', path + '/programacion', 200)[0]
    assert next(a for a in final['actividades'] if a['id'] == b3)['nombre'] == 'Base de conocimiento interna'
    assert next(a for a in final['actividades'] if a['id'] == b1)['meses'][6] == vigente['meses'][6]
    assert involucrado() == {b1}

    estados = {m['id']: (m['estado'], (m['versionResultante'] or {}).get('numero')) for m in api('07', mods, 200)[0]}
    assert estados == {primera['id']: ('aplicada', 2), segunda['id']: ('aplicada', 2), retirada['id']: ('retirada', None),
                       rechazada['id']: ('rechazada', None), tercera['id']: ('aplicada', 4)}, estados
    historial = next(m for m in api('07', mods, 200)[0] if m['id'] == primera['id'])['decisiones']
    assert [d['estado'] for d in historial] == ['observada', 'presentada', 'remitida', 'aplicada']
    eventos = {e['referencia'] for e in api('07', '/auditoria', 200)[0] if e['entidad'] == 'poa_modificacion'}
    assert {primera['id'], segunda['id'], tercera['id'], retirada['id'], rechazada['id']} <= eventos
    from auditoria_versiones_srs import ultimo_cambio
    expedientes = {m['id']: m for m in api('07', mods, 200)[0]}
    cambio = ultimo_cambio(api, 'poa_modificacion', primera['id'])
    assert cambio['version_producto'] == {'anterior': expedientes[primera['id']]['versionBase']['id'],
                                         'nuevo': aplicada_b['versionProducto']}
    assert cambio['version_poa']['nuevo'] == aplicada_b['versionPoa']
    traslado = ultimo_cambio(api, 'poa_reprogramacion', rep['id'])
    assert traslado['version_producto'] == {'anterior': aplicada_b['versionProducto'],
                                           'nuevo': expedientes[tercera['id']]['versionBase']['id']}
    assert traslado['version_poa']['nuevo'] == decision_rep['version']
    print('RF052: versiones de producto y POA verificadas tras modificación y reprogramación.')
    print('RF029-032: solicitud en ventana, revisión de Área, aplicación por Planificación, versiones A1/B2, '
          'retirada, rechazo, base obsoleta actualizada e involucrados conservados.')
    return dict(path=path, ejes=ejes, poa=poa['id'], A=A['id'], B=B['id'], a1=a1, b1=b1, b3=b3, b3_mod=dict(b3_new, nombre='Base de conocimiento interna'),
                responsable=resp)
