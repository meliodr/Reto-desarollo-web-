"""RF-053/057: operaciones públicas en el escenario histórico desechable."""
def solicitar(api, path, actividad):
    saldo=path+'/ejecucion/saldo?actividadId='+actividad+'&periodo=2002-03-01'
    assert api('05',saldo,200)[0]==dict(programado=2.45,reconocido=0,reservado=2,disponible=0.45)
    ruta=path+'/reprogramaciones'
    solicitud=dict(actividadId=actividad,origen='2002-03-01',destino='2002-06-01',cantidad=0.45,motivo='Trasladar solo los casos aún no declarados')
    api('06',ruta,403,'POST',solicitud)
    api('05',ruta,409,'POST',dict(solicitud,cantidad=0.46))
    api('05',ruta,422,'POST',dict(solicitud,destino='2003-01-01'))
    assert api('05',ruta,200)[0]==[]
    evento,_=api('05',ruta,201,'POST',solicitud)
    api('05',ruta,409,'POST',solicitud)
    historial,_=api('05',ruta,200)
    assert len(historial)==1 and historial[0]['id']==evento['id'] and historial[0]['reservado']==2
    decision=ruta+'/'+evento['id']+'/decision'
    def decidir(actor,accion,codigo):
        api(actor,decision,codigo,'POST',dict(accion=accion,motivo='Resolución de prueba: '+accion))
    def bandeja(actor):
        items = api(actor, '/bandeja', 200)[0]
        return [x['accion'] for x in items if x['id'] == evento['id']]
    assert bandeja('04') == ['Remitir solicitud']
    assert bandeja('08') == bandeja('07') == bandeja('12') == []
    decidir('08','rechazar',409)
    decidir('05','remitir',403)
    decidir('03','remitir',200)
    assert bandeja('04') == [] and bandeja('08') == ['Decidir solicitud']
    decidir('03','aprobar',403)
    decidir('08','rechazar',200)
    assert bandeja('08') == [] and bandeja('05') == ['Consultar rechazo']
    decidir('08','aprobar',409)
    registro=api('05',ruta,200)[0][0]
    assert registro['estado']=='rechazada' and [d['estado'] for d in registro['decisiones']]==['remitida','rechazada']
    assert api('05',saldo,200)[0]['programado']==2.45
    cobertura=next(a['id'] for a in api('05',path+'/programacion',200)[0]['actividades'] if a['regla']=='valor_final')
    corte=dict(solicitud,actividadId=cobertura)
    api('05',ruta,409,'POST',dict(corte,cantidad=40))
    completa=api('05',ruta,201,'POST',dict(corte,cantidad=80))[0]
    api('05',ruta+'/'+completa['id']+'/decision',200,'POST',dict(accion='retirar',motivo='Conservar medición en su corte original'))
    print('RF053: saldo reservado, traslado excesivo rechazado y rechazo final sin modificar el original.')
    return saldo


def resolver_tras_cierre(api, path, actividad):
    from ventanas import abrir_ventana, ventana_solicitudes, fuera_de_ventana
    abrir_ventana('2006-01-01')
    from ventanas import limites_inclusivos
    limites_inclusivos()
    ruta = path + '/reprogramaciones'
    cierres = path + '/ejecucion/cierres?periodo=2006-'
    solicitud = dict(actividadId=actividad, origen='2006-03-01', destino='2006-06-01', cantidad=0.45, motivo='Entrega en junio')
    fuera_de_ventana(api, ruta, solicitud, '2006-01-01')
    from participacion_srs import sql
    entrega = dict(actividadId=actividad, periodo='2006-01-01', valor=0, resultado='Sin ejecución')
    avances = path+'/ejecucion/avances'
    evidencias = path+'/ejecucion/evidencias'
    def plazo(apertura, limite):
        sql(f"""UPDATE sisplan.calendario_trimestral SET zona='America/Santo_Domingo',
            apertura=current_date+({apertura}), limite_entrega=now()+interval '{limite} hour'
            WHERE periodo='2006-01-01';""")
    def avisos(actor):
        tareas = [t for t in api(actor, '/bandeja', 200)[0] if t['detalle'].startswith('T1 de 2006 · ')]
        assert all(t['ruta'] == '/calendario' and 'America/Santo_Domingo' in t['detalle'] for t in tareas)
        return {t['accion'] for t in tareas}

    plazo(-2, 1)
    assert avisos('05') == {'Evaluación próxima', 'Vence el plazo de solicitudes'}
    assert avisos('06') == {'Evaluación próxima'}
    assert avisos('07') == avisos('08') == set()
    plazo(-2, 31 * 24)
    assert avisos('05') == {'Vence el plazo de solicitudes'}
    ventana_solicitudes('2006-01-01', False)
    plazo(-2, 1)
    assert avisos('05') == {'Evaluación próxima'}
    plazo(-2, -1)
    assert avisos('05') == set()
    ventana_solicitudes('2006-01-01', True)
    print('RF051: vencimientos separados por rol, zona, plazo y calendario aprobado.')
    for inicio, limite in [(1,48), (-2,-1)]:
        plazo(inicio, limite)
        api('05', avances, 404, 'POST', entrega)
    plazo(-2,1)
    avance = api('05', avances, 201, 'POST', entrega)[0]
    soporte = dict(ejecucionId=avance['id'], tipo='acta', referencia='Informe de enero')
    for inicio, limite in [(1,48), (-2,-1)]:
        plazo(inicio, limite)
        api('05', evidencias, 404, 'POST', soporte)
    plazo(-2,1)
    evidencia = api('05', evidencias, 201, 'POST', soporte)[0]
    plazo(-2,-1)
    origen = evidencias+'/'+evidencia['id']
    api('06', origen+'/revision', 200, 'POST', dict(estado='observada', observacion='Es un contrato'))
    cambios = origen+'/correcciones'
    propuesta = dict(campo='tipo', valor='contrato')
    exp = api('05', cambios, 201, 'POST', dict(accion='solicitar', detalle='Reclasificar el acta', **propuesta))[0]['expediente']
    for actor, accion in [('06','remitir'), ('03','autorizar'), ('05','corregir'), ('06','validar')]:
        datos = dict(accion=accion, expediente=exp, detalle='Comprobación de contrato')
        if accion == 'corregir':
            api(actor, cambios, 409, 'POST', dict(datos, campo='referencia', valor='Otro documento'))
            datos.update(propuesta)
        api(actor, cambios, 201, 'POST', datos)
    revisada = api('07', path+'/ejecucion', 200)[0]['avances'][0]['evidencias'][0]
    assert (revisada['tipoOriginal'], revisada['tipo'], revisada['referencia']) == ('acta', 'contrato', 'Informe de enero')
    api('03', cierres+'07-01', 201, 'POST', {})
    api('05', ruta, 409, 'POST', dict(solicitud, destino='2006-09-01'))
    expediente = api('05', ruta, 201, 'POST', solicitud)[0]['id']
    ventana_solicitudes('2006-01-01', False)
    cierre = api('03', cierres+'01-01', 201, 'POST', {actividad:'Reprogramación pendiente'})[0]
    for actor, accion in [('03','remitir'), ('08','aprobar'), ('03','aplicar')]:
        api(actor, ruta+'/'+expediente+'/decision', 200, 'POST', dict(accion=accion, motivo='Resolver tras el cierre'))
    registro = api('05', ruta, 200)[0][0]
    assert registro['estado'] == 'aplicada' and len(registro['decisiones']) == 3
    assert api('03', path+'/ejecucion', 200)[0]['cierres'][0]['resultado'] == cierre['resultado']
    assert api('05', path+'/ejecucion/saldo?actividadId='+actividad+'&periodo=2006-06-01', 200)[0]['programado'] == 0.45
    ventana_solicitudes('2006-01-01', True)
    api('05', ruta, 409, 'POST', dict(solicitud, cantidad=0.1))
    print('RF-044: decisión y aplicación tras cerrar el origen; destino cerrado y solicitud tardía rechazados.')


def aplicar(api,path,actividad):
    import os, subprocess
    assert os.environ.get('SISPLAN_CI_DESECHABLE')=='1'
    subprocess.run(['psql','-Xq','-h','127.0.0.1','-p','55432','-U','sisplan','-d','sisplan','-v','ON_ERROR_STOP=1'],input="""BEGIN;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';SET LOCAL sisplan.emisor='fixture';SET LOCAL sisplan.sujeto='fixture';
INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes) VALUES(gen_random_uuid(),'2313-01-01','UTC','{}',current_date-1,current_date,now()+interval '1 day',now()-interval '1 day',now()+interval '1 day');
INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='2313-01-01'; COMMIT;""",text=True,env={**os.environ,'PGPASSWORD':os.environ['SISPLAN_DB_PASSWORD']},check=True)
    from ventanas import ventana_solicitudes
    ruta=path+'/reprogramaciones';saldo=path+'/ejecucion/saldo?actividadId='+actividad+'&periodo=2313-'
    original=api('05',saldo+'03-01',200)[0];assert original['programado']==2.45
    solicitud=dict(actividadId=actividad,origen='2313-03-01',destino='2313-06-01',cantidad=0.45,motivo='El proveedor atenderá en junio')
    # RF-044: al cerrar la ventana no se aceptan nuevas solicitudes.
    ventana_solicitudes('2313-01-01',False)
    api('05',ruta,409,'POST',solicitud)
    ventana_solicitudes('2313-01-01',True)
    expediente=api('05',ruta,201,'POST',solicitud)[0]['id'];decision=ruta+'/'+expediente+'/decision'
    for actor,accion,status in [('03','aplicar',409),('03','remitir',200),('08','aprobar',200),('08','aplicar',403)]:
        api(actor,decision,status,'POST',dict(accion=accion,motivo=accion))
    assert api('05',saldo+'03-01',200)[0]==original
    avance=api('05',path+'/ejecucion/avances',201,'POST',dict(actividadId=actividad,periodo='2313-01-01',valor=0,resultado='Sin ejecución en enero'))[0]['id']
    def declarado():
        return next(a for a in api('05',path+'/ejecucion',200)[0]['avances'] if a['id']==avance)
    antes=declarado();assert antes['poaVersionId'] and antes['productoVersionId']
    api('03',decision,200,'POST',dict(accion='aplicar',motivo='Publicar distribución autorizada'))
    api('03',decision,409,'POST',dict(accion='aplicar',motivo='Reintento'))
    assert api('05',saldo+'03-01',200)[0]['programado']==2 and api('05',saldo+'06-01',200)[0]['programado']==0.45
    registro=api('05',ruta,200)[0][0];assert registro['original']==2.45 and registro['estado']=='aplicada'
    nueva=registro['decisiones'][-1];assert antes['poaVersionId']!=nueva['versionPoa'] and antes['productoVersionId']!=nueva['versionProducto'] and declarado()==antes
    plan=api('05',path+'/programacion',200)[0]; meses=plan['actividades'][0]['meses']
    from decimal import Decimal
    assert (Decimal(meses[2]),Decimal(meses[5]))==(Decimal('2'),Decimal('0.45'))
    compos=plan['composiciones'];assert {c['poaVersion'] for c in compos if c['poaVersion']}=={1,2}
    print('RF053: aprobar aún no mueve metas. Aplicar creó dos versiones nuevas una sola vez y conservó el original.')
