"""RF-041 historial del producto y RF-047 informe del POA por área e institución.

El historial parte del POA 2318 que dejan `modificacion_srs` y `descarte_srs`: el producto B pasó por las versiones 1 a 4
(modificación, reprogramación y modificación) y después se descartó. El informe usa un POA 2341 propio con metas
acumulativas de dos unidades del catálogo F0 y metas de valor final; los resultados y evidencias se cargan con SQL de fixture.
"""
from decimal import Decimal
from uuid import uuid4

from f0_smoke import AREA_1
from participacion_srs import sql

ANIO_INFORME = 2341


def comprobar(api, ctx):
    comprobar_historial(api, ctx)
    comprobar_informe(api)
    comprobar_agrupaciones(api, ctx)


def comprobar_agrupaciones(api, ctx):
    from alineacion_srs import modulo_pei
    ruta = '/poas/informe?anio=2318&trimestre=2'
    historica = ruta + '&version=1&agruparPor=eje'
    api('07', ruta + '&agruparPor=inventada', 422)
    oculto = api('07', historica, 200)[0]
    assert [g['dimension']['clave'] for g in oculto['institucion']['grupos']] == [None]
    modulo_pei(True)
    try:
        eje_a, eje_b = ctx['ejes']
        for version, metas in [(1, (3, 4)), (2, (4, 4)), (3, (4, 7))]:
            data = api('07', ruta + f'&version={version}&agruparPor=eje', 200)[0]
            area, = data['areas']
            for nivel in (area, data['institucion']):
                grupos = {g['dimension']['clave']: g for g in nivel['grupos']}
                assert len(nivel['grupos']) == len(grupos) == 2
                for eje, meta in zip(ctx['ejes'], metas, strict=True):
                    grupo = grupos[eje['id']]
                    assert grupo['dimension']['nombre'] == eje['nombre']
                    assert grupo['totales']['programado'] == meta, grupo
                    if nivel is area:
                        assert all(r['ejeId'] == eje['id'] for r in grupo['resultados'])
                    else:
                        assert grupo['resultados'] is None
        vigente = api('07', ruta + '&agruparPor=eje', 200)[0]
        assert [g['dimension']['clave'] for g in vigente['institucion']['grupos']] == [eje_a['id']]
        filtro = historica + '&ejeId=' + eje_b['id'] + '&estado=sin_evidencia'
        filtrado = api('07', filtro, 200)[0]
        resumen, = filtrado['institucion']['grupos']
        assert resumen['dimension']['clave'] == eje_b['id'] and resumen['totales']['declarado'] == 3
        assert [r['actividadId'] for r in filtrado['areas'][0]['grupos'][0]['resultados']] == [ctx['b1']]
        ajeno = api('12', filtro, 200)[0]
        assert ajeno['areas'] == [] and ajeno['institucion']['grupos'] == []
    finally:
        modulo_pei(False)

    for criterio, campo in [('producto', 'productoId'), ('responsable', 'responsable'),
                            ('estado', 'estado'), ('semaforo', 'semaforo')]:
        data = api('07', ruta + '&version=1&agruparPor=' + criterio, 200)[0]
        detalle = data['areas'][0]['grupos']
        assert sum(g['actividades'] for g in detalle) == 3
        for grupo in detalle:
            assert {r[campo] for r in grupo['resultados']} == {grupo['dimension']['clave']}
        assert [g['totales'] for g in detalle] == [g['totales'] for g in data['institucion']['grupos']]
    print('RF058: dos ejes en tres publicaciones, descarte posterior, filtros, totales y ámbito comprobados.')


def num(valor):
    return None if valor is None else Decimal(str(valor))


def comprobar_historial(api, ctx):
    path, B, b1, b3 = ctx['path'], ctx['B'], ctx['b1'], ctx['b3']
    historial = path + '/productos/' + B + '/historial'
    api('07', path + '/productos/' + str(uuid4()) + '/historial', 404)
    api('12', historial, 404)
    data, _ = api('07', historial, 200)
    assert data['producto'] == 'Mesa de ayuda'

    # Ejecución por período con la programación aplicable al declarar: mayo se declaró con la versión 1 (meta 1),
    # aunque la versión 2 la subió a 3; la base de conocimiento se declaró ya con la versión 2.
    filas = {(f['actividadId'], f['periodo']): f for f in data['ejecucion']['periodos']}
    abril, mayo, base = filas[(b1, '2318-04-01')], filas[(b1, '2318-05-01')], filas[(b3, '2318-05-01')]
    assert (abril['versionProducto'], num(abril['programado']), num(abril['declarado']), abril['situacion']) == (1, 2, 2, 'completada'), abril
    assert (mayo['versionProducto'], num(mayo['programado']), num(mayo['declarado'])) == (1, 1, 1), mayo
    assert (base['versionProducto'], num(base['programado']), base['actividad']) == (2, 1, 'Base de conocimiento'), base
    for fila in (abril, mayo, base):
        assert fila['verificacion'] == 'sin_evidencia' and num(fila['verificado']) == 0 and fila['evidencias'] == []
        assert fila['explicacion']['resultado'] and fila['autor']['sujeto'] and fila['registradaEn']
    # Sin resultado rige la última versión oficial del producto, que el descarte conserva (versión 4).
    enero = filas[(b1, '2318-01-01')]
    assert (enero['versionProducto'], num(enero['programado']), enero['declarado'], enero['situacion']) == (4, 1, None, 'por_ejecutar'), enero
    assert all(f['periodo'][:4] == '2318' for f in data['ejecucion']['periodos'])
    assert data['ejecucion']['evaluaciones'] == []

    # Planificación por separado: versiones, diferencias consecutivas y decisiones con fechas y autores.
    plan = data['planificacion']
    assert [v['numero'] for v in plan['versiones']] == [1, 2, 3, 4]
    assert all(v['aprobadaEn'] and v['autor']['sujeto'] and v['versionesPoa'] for v in plan['versiones'])
    primera, reprogramacion, tercera = plan['diferencias']
    cambios = {c.get('actividadId'): c for c in primera['cambios']}
    assert (primera['desde'], primera['hasta']) == (1, 2)
    assert cambios[b3]['cambio'] == 'agregada' and any(c['cambio'] == 'excluida' and c['actividad'] == 'Encuesta de satisfacción'
                                                        for c in primera['cambios'])
    campos = {c['campo']: (num(c['antes']), num(c['despues'])) for c in cambios[b1]['campos']}
    assert campos == {'meta': (6, 8), 'mes 5': (1, 3)}, campos
    meses = {c['campo'] for c in reprogramacion['cambios'][0]['campos']}
    assert reprogramacion['cambios'][0]['actividadId'] == b1 and meses == {'mes 6', 'mes 7'}, reprogramacion
    assert [(c['actividadId'], [x['campo'] for x in c['campos']]) for c in tercera['cambios']] == [(b3, ['nombre'])], tercera
    assert all(d['fecha'] and d['autor']['sujeto'] for d in plan['diferencias'])
    expedientes = [(d['expediente'], d['estado']) for d in plan['decisiones']]
    assert sorted(expedientes) == sorted([('modificacion', 'aplicada'), ('modificacion', 'aplicada'), ('modificacion', 'retirada'),
                                          ('reprogramacion', 'aplicada'), ('descarte', 'rechazada'), ('descarte', 'retirada'),
                                          ('descarte', 'aplicada')]), expedientes
    assert all(d['solicitante']['sujeto'] and d['presentadaEn'] and d['decisiones'] for d in plan['decisiones'])
    fechas = [d['presentadaEn'] for d in plan['decisiones']]
    assert fechas == sorted(fechas)
    # RF-058. La publicación 2 reutilizó la primera versión de B. No le pertenecen las
    # declaraciones de la publicación 1, aunque las actividades tienen los mismos UUID.
    ruta = f'/poas/informe?anio=2318&trimestre=2&productoId={B}'
    def por_version(numero, filtro=''):
        informe = api('07', ruta + f'&version={numero}' + filtro, 200)[0]
        assert informe['version'] == numero and numero in informe['versiones']
        return {r['actividadId']: r for a in informe['areas'] for g in a['grupos'] for r in g['resultados']}

    primera = por_version(1, '&estado=sin_evidencia')
    assert set(primera) == {b1} and primera[b1]['declarado'] == 3 and primera[b1]['programado'] == 4
    segunda = por_version(2)
    assert segunda[b1]['declarado'] is None and segunda[b1]['estado'] == 'sin_declaracion'
    tercera = por_version(3)
    assert tercera[b1]['declarado'] is None and tercera[b1]['programado'] == 6
    assert tercera[b3]['actividad'] == 'Base de conocimiento' and tercera[b3]['declarado'] == 1
    ajena = api('12', ruta + '&version=1', 200)[0]
    assert ajena['versiones'] == [] and ajena['areas'] == [] and ajena['institucion']['grupos'] == []
    print('RF058: las declaraciones se limitan a la publicación y versión de producto elegidas.')
    print('RF041: historial del producto con programación aplicable por período, resultados, explicaciones y evidencias, '
          'y planificación aparte con versiones, diferencias, decisiones, fechas y autores.')


def comprobar_informe(api):
    poa, _ = api('05', '/poas', 201, 'POST', {'anio': ANIO_INFORME, 'dependenciaId': AREA_1})
    path = '/poas/' + poa['id']
    data, h = api('05', path + '/programacion', 200); tag = h['ETag']
    yo = api('05', '/sesion', 200)[0]['actor']['sujeto']
    resp = next(r for r in data['responsables'] if r['sujeto'] == yo)
    producto, h = api('05', path + '/productos', 201, 'POST', {'nombre': 'Formación y conectividad'}, tag); tag = h['ETag']
    def meses(**valores):
        return [valores.get(f'm{n}') for n in range(1, 13)]
    actividades = {
        't1': ('Talleres de inducción', 'unidad', 'acumulativa', '4', meses(m1='2', m2='2')),
        't2': ('Talleres de seguridad', 'unidad', 'acumulativa', '3', meses(m1='1', m3='2', m4='0')),
        'p1': ('Personas capacitadas', 'expediente', 'acumulativa', '10', meses(m2='10')),
        'c1': ('Cobertura de red', 'porcentaje', 'valor_final', '80', meses(m1='50', m3='80')),
        'c2': ('Disponibilidad de servicios', 'porcentaje', 'valor_final', '99', meses(m3='99')),
    }
    ids = {clave: str(uuid4()) for clave in actividades}
    for clave, (nombre, unidad, regla, meta, programa) in actividades.items():
        _, h = api('05', path + '/actividades/' + ids[clave], 200, 'PUT', {
            'productoId': producto['id'], 'nombre': nombre, 'meta': meta, 'unidad': unidad, 'regla': regla, 'responsable': resp,
            'inicio': f'{ANIO_INFORME}-01-01', 'fin': f'{ANIO_INFORME}-12-31', 'meses': programa}, tag); tag = h['ETag']
    from formulacion_srs import completar_ficha
    tag = completar_ficha(api, path, producto['id'])
    flujo = path + '/productos/' + producto['id'] + '/transiciones'
    for actor, accion in [('05', 'remitir'), ('06', 'elevar'), ('03', 'aprobar_tecnico')]:
        _, h = api(actor, flujo, 200, 'POST', {'accion': accion}, tag); tag = h['ETag']
    version = next(p['versionId'] for p in api('03', path + '/programacion', 200)[0]['productos'] if p['id'] == producto['id'])
    _, h = api('05', path + '/transiciones', 200, 'POST', {'accion': 'enviar', 'versiones': [version]}, tag); tag = h['ETag']
    _, h = api('06', path + '/transiciones', 200, 'POST', {'accion': 'aprobar_area'}, tag); tag = h['ETag']
    for accion, actor in [('consolidar', '03'), ('aprobar', '08'), ('publicar', '03')]:
        _, h = api(actor, path + '/transiciones', 200, 'POST', {'accion': accion}, tag); tag = h['ETag']

    # Resultados del primer trimestre: validados, presentados sin validar y sin evidencia.
    avances = [('t1', 1, 2, 'validada'), ('t1', 2, 1, 'presentada'), ('t2', 1, 1, 'validada'), ('p1', 2, 10, 'validada'),
               ('c1', 1, 50, 'validada'), ('c1', 3, 70, 'validada'), ('c2', 3, 99, None)]
    sentencias = []
    for clave, mes, valor, estado in avances:
        ejecucion = str(uuid4())
        # p1 conserva la procedencia de la declaración. Las demás reproducen filas
        # heredadas sin versión, para las que solo se conoce el expediente anual.
        procedencia = (f"(SELECT id FROM sisplan.poa_version_oficial WHERE poa_id='{poa['id']}' AND numero=1),'{version}'"
                       if clave == 'p1' else 'NULL,NULL')
        sentencias.append(f"""INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado,desviacion,
                                                               poa_version_id,producto_version_id)
            VALUES('{ejecucion}','{poa['id']}','{ids[clave]}','{ANIO_INFORME}-{mes:02d}-01',{valor},
                   'Resultado del mes','Ajuste del mes',{procedencia});""")
        if estado:
            sentencias.append(f"""INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia,estado)
                VALUES('{uuid4()}','{ejecucion}',1,'acta','Acta de {clave}','{estado}');""")
    sql('\n'.join(sentencias))

    informe = '/poas/informe'
    api('03', informe, 422)
    api('03', informe + f'?anio={ANIO_INFORME}&trimestre=5', 422)
    api('sinMembresia', informe + f'?anio={ANIO_INFORME}', 403)
    data, _ = api('03', informe + f'?anio={ANIO_INFORME}&trimestre=1', 200)
    assert (data['desde'], data['hasta']) == (f'{ANIO_INFORME}-01-01', f'{ANIO_INFORME}-03-31')
    area = next(a for a in data['areas'] if a['dependenciaId'] == AREA_1)
    grupos = {(g['unidad'], g['regla']): g for g in area['grupos']}
    assert list(grupos) == [('expediente', 'acumulativa'), ('porcentaje', 'valor_final'), ('unidad', 'acumulativa')], list(grupos)

    # Acumulativas: solo se suman aportes de la misma unidad; lo presentado sin validar no cuenta como verificado.
    talleres = grupos[('unidad', 'acumulativa')]
    totales = {k: num(v) for k, v in talleres['totales'].items()}
    assert totales == {'programado': 7, 'declarado': 4, 'verificado': 3, 'cumplimiento': Decimal('42.86')}, totales
    assert talleres['distribucion'] == {'verde': 0, 'amarillo': 0, 'rojo': 2, 'noAplica': 0, 'sinReglaValidada': 0}
    personas = grupos[('expediente', 'acumulativa')]
    assert num(personas['totales']['verificado']) == 10 and personas['distribucion']['verde'] == 1
    # Valor final: rige la medición del corte (marzo), sin sumar enero ni otras metas, y no hay total del grupo.
    finales = grupos[('porcentaje', 'valor_final')]
    assert finales['totales'] is None and finales['distribucion'] == {'verde': 0, 'amarillo': 1, 'rojo': 1, 'noAplica': 0, 'sinReglaValidada': 0}
    cobertura = next(r for r in finales['resultados'] if r['actividadId'] == ids['c1'])
    assert (num(cobertura['programado']), num(cobertura['declarado']), num(cobertura['verificado']),
            num(cobertura['cumplimiento']), cobertura['semaforo']) == (80, 70, 70, Decimal('87.5'), 'amarillo'), cobertura
    disponibilidad = next(r for r in finales['resultados'] if r['actividadId'] == ids['c2'])
    assert (num(disponibilidad['declarado']), num(disponibilidad['verificado']), disponibilidad['semaforo']) == (99, 0, 'rojo')
    # El estado filtra después de consolidar el trimestre. El primer taller combina
    # un mes verificado y otro pendiente, por lo que conserva ambos aportes en su fila.
    for estado, claves in [('verificada', {'p1', 't2', 'c1'}), ('pendiente', {'t1'}), ('sin_evidencia', {'c2'})]:
        por_estado = api('03', informe + f'?anio={ANIO_INFORME}&trimestre=1&estado={estado}', 200)[0]
        filas = [r for a in por_estado['areas'] for g in a['grupos'] for r in g['resultados']]
        assert {r['actividadId'] for r in filas} == {ids[k] for k in claves}
        assert all(r['estado'] == estado for r in filas)
        assert sum(g['actividades'] for g in por_estado['institucion']['grupos']) == len(filas)
        if estado == 'pendiente':
            assert filas[0]['declarado'] == 3 and filas[0]['verificado'] == 2
    historico = api('03', informe + f'?anio={ANIO_INFORME}&trimestre=1&version=1', 200)[0]
    filas = [r for a in historico['areas'] for g in a['grupos'] for r in g['resultados']]
    assert [(r['actividadId'], r['declarado'], r['verificado']) for r in filas if r['declarado'] is not None] == [(ids['p1'], 10, 10)]
    # Los totales cuadran con las filas visibles del área.
    for grupo in area['grupos']:
        assert grupo['actividades'] == len(grupo['resultados'])
        if grupo['totales']:
            assert num(grupo['totales']['programado']) == sum(num(r['programado']) for r in grupo['resultados'])
            assert num(grupo['totales']['verificado']) == sum(num(r['verificado']) for r in grupo['resultados'])
    institucion = {(g['unidad'], g['regla']): g for g in data['institucion']['grupos']}
    assert institucion[('unidad', 'acumulativa')]['totales'] == talleres['totales'] and 'promedio' not in data['institucion']
    assert all(g['resultados'] is None for g in data['institucion']['grupos'])
    # El año completo agrega los mismos datos porque solo hay programación en el primer trimestre.
    anual, _ = api('07', informe + f'?anio={ANIO_INFORME}', 200)
    assert anual['institucion'] == data['institucion']
    # RF046: conservar las cinco actividades aunque no tengan metas en el trimestre.
    segundo, _ = api('03', informe + f'?anio={ANIO_INFORME}&trimestre=2', 200)
    no_evaluables = {r['actividadId']: r for a in segundo['areas'] for g in a['grupos'] for r in g['resultados']}
    assert set(no_evaluables) == set(ids.values())
    assert all(r['semaforo'] == 'no_aplica' and r['cumplimiento'] is None for r in no_evaluables.values())
    assert no_evaluables[ids['t2']]['programado'] == 0 and no_evaluables[ids['t2']]['metaCero']
    assert not no_evaluables[ids['t2']]['sinProgramacion']
    assert no_evaluables[ids['t1']]['programado'] is None and no_evaluables[ids['t1']]['sinProgramacion']
    assert all(sum(g['distribucion'].values()) == g['actividades'] for a in segundo['areas'] for g in a['grupos'])
    # Los filtros se aplican al detalle y a los mismos totales; una selección ajena no amplía el ámbito.
    rojos, _ = api('03', informe + f'?anio={ANIO_INFORME}&trimestre=1&semaforo=rojo', 200)
    assert {r['actividadId'] for a in rojos['areas'] for g in a['grupos'] for r in g['resultados']} == {ids['t1'], ids['t2'], ids['c2']}
    assert sum(g['actividades'] for g in rojos['institucion']['grupos']) == 3
    for filtro in [f'productoId={uuid4()}', f'dependenciaId={uuid4()}', 'responsable=cuenta-ajena', f'ejeId={uuid4()}']:
        vacio, _ = api('03', informe + f'?anio={ANIO_INFORME}&{filtro}', 200)
        assert vacio['areas'] == [] and vacio['institucion']['grupos'] == []
    filtrado, _ = api('03', informe + f'?anio={ANIO_INFORME}&productoId={producto["id"]}&responsable={resp["sujeto"]}', 200)
    assert filtrado['institucion'] == anual['institucion']
    api('03', informe + f'?anio={ANIO_INFORME}&semaforo=inventado', 422)
    assert api('03', informe + '?anio=9999&trimestre=4', 200)[0]['hasta'] == '9999-12-31'
    # El alcance lo fija la RLS: otra área no ve este POA.
    ajeno, _ = api('12', informe + f'?anio={ANIO_INFORME}', 200)
    assert all(a['dependenciaId'] != AREA_1 for a in ajeno['areas']) and ajeno['institucion']['grupos'] == []
    ajeno_filtrado, _ = api('12', informe + f'?anio={ANIO_INFORME}&dependenciaId={AREA_1}', 200)
    assert ajeno_filtrado['areas'] == [] and ajeno_filtrado['institucion']['grupos'] == []
    print('RF047: informe por área e institución agrupado por unidad y regla, acumulativas sumadas, valor final por corte '
          'sin sumar, distribución por semáforo sin promedio global y alcance por RLS.')
