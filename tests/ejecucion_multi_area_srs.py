"""RF-010/026/039/050/058. Dos áreas aprobadas en el mismo POA y sus cierres."""
import os
from uuid import uuid4

from f0_smoke import A, AREA_1, AREA_2
from formulacion_srs import completar_ficha
from participacion_srs import sql


def comprobar(api):
    assert os.environ.get('SISPLAN_CI_DESECHABLE') == '1'
    miembro = f"institucion_id='{A}' AND sujeto='30000000-0000-4000-8000-000000000009'"
    sql(f"UPDATE sisplan.membresia SET rol='DirectorArea', dependencia_id='{AREA_2}' WHERE {miembro};")
    try:
        ejecutar(api)
    finally:
        sql(f"UPDATE sisplan.membresia SET rol='ComiteEstrategico', dependencia_id=NULL WHERE {miembro};")


def ejecutar(api):
    plan = api('05', '/poas', 201, 'POST', dict(anio=2005))[0]['id']
    ruta = '/poas/' + plan
    programacion = ruta + '/programacion'
    ejecucion = ruta + '/ejecucion'
    areas = [(AREA_1, '05', '06'), (AREA_2, '12', '09')]
    tag = api('04', programacion, 200)[1]['ETag']
    api('04', ruta + '/areas/' + AREA_2, 201, 'PUT', {}, tag)
    versiones, actividades, evidencias = {}, {}, {}
    for area, autor, director in areas:
        datos, h = api(autor, programacion, 200)
        producto, h = api(autor, ruta + '/productos', 201, 'POST', dict(nombre='Producto ' + autor), h['ETag'])
        pid, aid = producto['id'], str(uuid4())
        actividades[area] = aid
        actividad = dict(productoId=pid, nombre='Actividad ' + autor, meta='10', unidad='unidad', regla='acumulativa',
                         meses=['10'] + [None]*11, responsable=datos['responsables'][0], inicio='2005-01-01', fin='2005-12-31')
        api(autor, ruta + '/actividades/' + aid, 200, 'PUT', actividad, h['ETag'])
        tag = completar_ficha(api, ruta, pid, autor)
        for actor, accion in [(autor,'remitir'), (director,'elevar'), ('03','aprobar_tecnico')]:
            _, h = api(actor, ruta + '/productos/' + pid + '/transiciones', 200, 'POST', dict(accion=accion), tag)
            tag = h['ETag']
        versiones[area] = api(autor, programacion, 200)[0]['productos'][0]['versionId']

    def paso(actor, accion, esperado=200, **datos):
        nonlocal tag
        _, h = api(actor, ruta + '/transiciones', esperado, 'POST', dict(accion=accion, **datos), tag)
        if esperado == 200:
            tag = h['ETag']

    for area, autor, director in areas:
        paso(autor, 'enviar', dependenciaId=area, versiones=[versiones[area]])
        assert any(t['id']==plan and t['accion']=='Decidir composición' for t in api(director,'/bandeja',200)[0])
    paso('06', 'aprobar_area', dependenciaId=AREA_1)
    paso('03', 'consolidar', 409)
    paso('09', 'aprobar_area', dependenciaId=AREA_2)
    paso('03', 'consolidar')
    # Retirar un área consolidada no invalida la autorización de su vecina.
    def seleccion(area):
        return next(c for c in api('04', programacion, 200)[0]['composiciones']
                    if c['dependenciaId']==area and c['estado']=='aprobada')
    otra_area = seleccion(AREA_2)
    paso('05', 'retirar', composicionId=seleccion(AREA_1)['composicionId'])
    assert seleccion(AREA_2)==otra_area
    paso('08', 'aprobar', 409)
    paso('05', 'enviar', dependenciaId=AREA_1, versiones=[versiones[AREA_1]])
    paso('06', 'aprobar_area', dependenciaId=AREA_1)
    paso('03', 'consolidar')
    assert seleccion(AREA_2)==otra_area
    paso('08', 'aprobar')
    paso('03', 'publicar')
    oficial = api('04', programacion, 200)[0]
    assert sorted(c['versionId'] for c in oficial['composiciones'] if c['poaVersion']==1) == sorted(versiones.values())

    # Solo sembrar las declaraciones del período vencido. Las decisiones se cursan por HTTP.
    for area, autor, director in areas:
        avance, ev = str(uuid4()), str(uuid4())
        evidencias[area] = ev
        sql(f"""INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado,registrada_en)
                VALUES('{avance}','{plan}','{actividades[area]}','2005-01-01',10,'Resultado {autor}','2005-02-01');
                INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia,registrada_en)
                VALUES('{ev}','{avance}',1,'acta','Acta {autor}','2005-02-02');
                INSERT INTO sisplan.poa_archivo_evidencia(evidencia_id,contenido) VALUES('{ev}','Acta {autor}');""")

    def ids(filas):
        return {a['actividadId'] for a in filas}

    for area, autor, director in areas:
        otra = AREA_2 if area == AREA_1 else AREA_1
        pendientes = {t['id'] for t in api(director,'/bandeja',200)[0] if t['accion']=='Revisar evidencia'}
        assert pendientes.intersection(evidencias.values()) == {evidencias[area]}
        for actor in (autor, director):
            datos = api(actor, ejecucion, 200)[0]
            assert ids(datos['avances']) == {actividades[area]}
            assert datos['avances'][0]['evidencias'][0]['id'] == evidencias[area]
            for destino, codigo in [(area,200), (otra,404)]:
                api(actor, ejecucion + '/saldo?periodo=2005-01-01&actividadId=' + actividades[destino], codigo)
                archivo = api(actor, ejecucion + '/evidencias/' + evidencias[destino] + '/archivo', codigo)[0]
                if codigo == 200:
                    assert archivo == ('Acta ' + autor).encode()
            informe = api(actor, '/poas/informe?anio=2005&trimestre=1', 200)[0]
            assert [a['dependenciaId'] for a in informe['areas']] == [area]
            assert informe['institucion']['grupos'][0]['actividades'] == 1
        api(director, ejecucion + '/evidencias/' + evidencias[otra] + '/revision', 404, 'POST', dict(estado='validada'))
    api('06', ejecucion + '/evidencias/' + evidencias[AREA_1] + '/revision', 200, 'POST', dict(estado='validada'))
    corte = ejecucion + '/cierres?periodo=2005-'
    primero = api('03', corte + '01-01', 201, 'POST', {actividades[AREA_2]:'Verificar el acta'})[0]
    assert ids(primero['resultado']['actividades']) == set(actividades.values())
    api('03', ejecucion + '/regularizaciones', 201, 'POST', dict(cierreId=primero['id'], evidenciaId=evidencias[AREA_2],
        decision='validada', motivo='Acta cotejada', periodoResolucion='2005-04-01'))
    for mes in ['04','07','10']:
        api('03', corte + mes + '-01', 201, 'POST', {})
    anual = ejecucion + '/cierre-anual'
    original = api('03', anual, 201, 'POST')[0]
    sql(f"""SET LOCAL ROLE sisplan_app;
            SET LOCAL sisplan.emisor='http://127.0.0.1:8080/realms/sisplan';
            SET LOCAL sisplan.sujeto='30000000-0000-4000-8000-000000000005';
            DO $$ BEGIN
            IF has_column_privilege('sisplan.poa_cierre','resultado','SELECT')
                OR has_column_privilege('sisplan.poa_cierre_anual','resultado','SELECT')
                OR (SELECT count(*) FROM sisplan.poa_ejecucion WHERE poa_id='{plan}') <> 1
                OR (SELECT jsonb_array_length(resultado->'actividadesAnuales')
                    FROM sisplan.anual_por_ambito WHERE poa_id='{plan}') IS DISTINCT FROM 1
            THEN RAISE EXCEPTION 'Ámbito de ejecución incorrecto en SQL'; END IF;
            END $$;""")
    for area, autor, director in areas:
        for actor in (autor, director):
            datos = api(actor, ejecucion, 200)[0]
            visible = api(actor, anual, 200)[0]
            assert len(datos['cierres']) == len(visible['trimestres']) == 4
            for c in datos['cierres'] + visible['trimestres']:
                assert ids(c['resultado']['actividades']) == {actividades[area]}
            assert ids(visible['actividadesAnuales']) == {actividades[area]}
            esperado = int(area == AREA_2)
            assert len(visible['regularizacionesAlConsolidar']) == len(datos['regularizaciones']) == esperado
    assert api('07', anual, 200)[0] == original
    assert ids(original['actividadesAnuales']) == set(actividades.values())
    assert ids(api('07', ejecucion, 200)[0]['avances']) == set(actividades.values())
    print('RF-010/026/039/050/058 comprobados con dos áreas publicadas, soportes, saldos, bandeja y cinco cierres.')
