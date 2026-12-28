"""RF-045/046/048: cierre de un POA histórico, solo en el Compose desechable."""
import os
import subprocess
from uuid import uuid4
from f0_smoke import AREA_1


def comprobar_semaforo(api):
    assert os.environ.get('SISPLAN_CI_DESECHABLE')=='1'
    poa,_=api('04','/poas',201,'POST',dict(anio=2004,dependenciaId=AREA_1))
    path='/poas/'+poa['id']; plan,h=api('04',path+'/programacion',200)
    responsable=next(r for r in plan['responsables'] if r['sujeto']==api('05','/sesion',200)[0]['actor']['sujeto'])
    producto,h=api('04',path+'/productos',201,'POST',dict(nombre='Umbrales de evaluación'),h['ETag'])
    # Primer trimestre: (meta, verificado, porcentaje oficial, semáforo).
    casos=[(40,36,90,'verde'),(100,110,110,'verde'),(100,70,70,'amarillo'),(100,69,69,'rojo'),(100,0,0,'rojo'),(100,None,0,'rojo'),(0,None,None,'no_aplica'),(None,None,None,'no_aplica')]
    casos.extend([(100,69.996,69.996,'rojo'),(100,89.996,89.996,'amarillo')])
    ids=[]
    for i,(meta,_,_,_) in enumerate(casos):
        aid=str(uuid4());ids.append(aid)
        # Una meta real en abril permite programar una actividad sin meta en T1.
        meses=[None if meta is None else str(meta),None,None,'1']+[None]*8
        _,h=api('04',path+'/actividades/'+aid,200,'PUT',dict(productoId=producto['id'],nombre='Indicador '+str(i),regla='acumulativa',meta=str((meta or 0)+1),unidad='unidad',responsable=responsable,inicio='2004-01-01',fin='2004-12-31',meses=meses),h['ETag'])
    sin_regla={}
    for regla in ('reduccion','maximo','promedio'):
        aid=str(uuid4()); sin_regla[aid]=regla
        _,h=api('04',path+'/actividades/'+aid,200,'PUT',dict(productoId=producto['id'],nombre='Sin fórmula '+regla,regla=regla,meta='100',unidad='unidad',responsable=responsable,inicio='2004-01-01',fin='2004-12-31',meses=['100',None,None]+[None]*9),h['ETag'])
    from formulacion_srs import completar_ficha
    h = {'ETag': completar_ficha(api, path, producto['id'])}
    for actor,accion in [('05','remitir'),('06','elevar'),('03','aprobar_tecnico')]:
        _,h=api(actor,path+'/productos/'+producto['id']+'/transiciones',200,'POST',dict(accion=accion),h['ETag'])
    version=api('04',path+'/programacion',200)[0]['productos'][0]['versionId']
    _,h=api('05',path+'/transiciones',200,'POST',dict(accion='enviar',versiones=[version]),h['ETag'])
    _,h=api('06',path+'/transiciones',200,'POST',dict(accion='aprobar_area'),h['ETag'])
    for actor,accion in [('03','consolidar'),('08','aprobar'),('03','publicar')]:
        _,h=api(actor,path+'/transiciones',200,'POST',dict(accion=accion),h['ETag'])
    # Solo preparar declaraciones previas al vencimiento. Revisión, decisión y consulta son HTTP.
    for aid,(_,valor,_,_) in zip(ids,casos):
        if valor is None: continue
        ejec,ev=str(uuid4()),str(uuid4())
        subprocess.run(['psql','-Xq','-h','127.0.0.1','-p','55432','-U','sisplan','-d','sisplan','-v','ON_ERROR_STOP=1','-v','plan='+poa['id'],'-v','aid='+aid,'-v','valor='+str(valor),'-v','ejec='+ejec,'-v','ev='+ev],input="""BEGIN;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001'; SET LOCAL sisplan.emisor='fixture'; SET LOCAL sisplan.sujeto='fixture';
INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado,registrada_en) VALUES(:'ejec',:'plan',:'aid','2004-01-01',:'valor','Resultado de la medición','2004-03-15');
INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia,registrada_en) VALUES(:'ev',:'ejec',1,'acta','Acta de medición','2004-03-16'); COMMIT;""",text=True,env={**os.environ,'PGPASSWORD':os.environ['SISPLAN_DB_PASSWORD']},check=True)
        api('06',path+'/ejecucion/evidencias/'+ev+'/revision',200,'POST',dict(estado='validada'))
    corte=path+'/ejecucion/cierres?periodo=2004-01-01'
    acciones={aid:'Verificar los casos sin completar' for aid,caso in zip(ids,casos) if caso[3]=='rojo'}
    rojos=api('03',corte,422,'POST',{})[0]['pendientes'];assert {r['id'] for r in rojos}==set(acciones)
    api('03',corte,422,'POST',{**acciones,ids[0]:'Acción extra'})
    cierre=api('03',corte,201,'POST',acciones)[0]; filas={a['actividadId']:a for a in cierre['resultado']['actividades']}
    informe=api('07','/poas/informe?anio=2004&trimestre=1',200)[0]
    resultados={r['actividadId']:r for area in informe['areas'] for grupo in area['grupos'] for r in grupo['resultados']}
    grupos={g['regla']:g for g in informe['institucion']['grupos']}
    for regla in sin_regla.values():
        assert grupos[regla]['distribucion'] == dict(verde=0, amarillo=0, rojo=0, noAplica=0, sinReglaValidada=1)
    totales=grupos['acumulativa']['totales']
    assert totales['declarado']==totales['verificado']==444.992 and totales['programado']==740,totales
    for aid,(meta,valor,porcentaje,color) in zip(ids,casos):
        assert (resultados[aid]['cumplimiento'],resultados[aid]['semaforo'])==(porcentaje,color),resultados[aid]
        f=filas[aid];assert (f['programado'],f['declarado'],f['cumplimientoVerificado'],f['semaforo'])==(meta,valor,porcentaje,color),f
        assert f['areaId']==str(AREA_1) and f['responsable']==responsable['sujeto']
        assert f['sinReporte']==(valor is None and meta==100) and f['accionCorrectiva']==acciones.get(aid)
    for aid,rule in sin_regla.items():
        row=resultados[aid]; close=filas[aid]
        assert row['regla']==rule and row['cumplimiento'] is None and row['semaforo'] is None
        assert row['sinReglaValidada'] and not row['sinProgramacion'] and row['sinDeclaracion'] and not row['metaCero']
        assert row['programado'] is row['declarado'] is row['verificado'] is None
        assert [(m['periodo'],m['programado'],m['declarado'],m['verificado']) for m in row['detalleMensual']] == [
            ('2004-01-01',100,None,0), ('2004-02-01',None,None,0), ('2004-03-01',None,None,0)]
        assert close['regla']==rule and close['cumplimientoVerificado'] is None and close['semaforo'] is None
        assert close['sinReglaValidada'] and close['sinReporte'] and close['programado']==100 and close['declarado'] is None and close['verificado']==0
    assert api('07',path+'/ejecucion',200)[0]['cierres'][0]['resultado']==cierre['resultado']
    print('RF045/046/048: 36/40, 110/100, umbrales 70/69, cero declarado, omisión, meta cero y ausente; acciones solo en rojo.')
