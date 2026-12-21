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


def aplicar(api,path,actividad):
    import os, subprocess
    assert os.environ.get('SISPLAN_CI_DESECHABLE')=='1'
    subprocess.run(['psql','-Xq','-h','127.0.0.1','-p','55432','-U','sisplan','-d','sisplan','-v','ON_ERROR_STOP=1'],input="""BEGIN;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';SET LOCAL sisplan.emisor='fixture';SET LOCAL sisplan.sujeto='fixture';
INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes) VALUES(gen_random_uuid(),'2313-01-01','UTC','{}',current_date-1,current_date,now()+interval '1 day',now()-interval '1 day',now()+interval '1 day');
INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='2313-01-01'; COMMIT;""",text=True,env={**os.environ,'PGPASSWORD':os.environ['SISPLAN_DB_PASSWORD']},check=True)
    from participacion_srs import sql
    from ventanas import ventana_solicitudes
    ruta=path+'/reprogramaciones';saldo=path+'/ejecucion/saldo?actividadId='+actividad+'&periodo=2313-'
    original=api('05',saldo+'03-01',200)[0];assert original['programado']==2.45
    solicitud=dict(actividadId=actividad,origen='2313-03-01',destino='2313-06-01',cantidad=0.45,motivo='El proveedor atenderá en junio')
    # RF-044: al cerrar la ventana no se aceptan nuevas solicitudes.
    ventana_solicitudes('2313-01-01',False)
    api('05',ruta,409,'POST',solicitud)
    ventana_solicitudes('2313-01-01',True)
    # Un destino cerrado impide presentar una nueva solicitud.
    sql(f"INSERT INTO sisplan.poa_cierre(id,poa_id,periodo,resultado) VALUES(gen_random_uuid(),'{path.split('/')[-1]}','2313-07-01','{{}}')")
    api('05',ruta,409,'POST',dict(solicitud,destino='2313-09-01'))
    expediente=api('05',ruta,201,'POST',solicitud)[0]['id'];decision=ruta+'/'+expediente+'/decision'
    for actor,accion,status in [('03','aplicar',409),('03','remitir',200),('08','aprobar',200),('08','aplicar',403)]:
        api(actor,decision,status,'POST',dict(accion=accion,motivo=accion))
    assert api('05',saldo+'03-01',200)[0]==original
    avance=api('05',path+'/ejecucion/avances',201,'POST',dict(actividadId=actividad,periodo='2313-01-01',valor=0,resultado='Sin ejecución en enero'))[0]['id']
    def declarado():
        return next(a for a in api('05',path+'/ejecucion',200)[0]['avances'] if a['id']==avance)
    antes=declarado();assert antes['poaVersionId'] and antes['productoVersionId']
    # RF-044: el expediente oportuno se resuelve y aplica tras cerrar su trimestre de origen.
    ventana_solicitudes('2313-01-01',False)
    sql(f"INSERT INTO sisplan.poa_cierre(id,poa_id,periodo,resultado) VALUES(gen_random_uuid(),'{path.split('/')[-1]}','2313-01-01','{{}}')")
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
