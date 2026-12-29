"""RF018/023/025 y cronograma: ejecutar en BD de prueba con fixtures F0, nunca en demo."""
from uuid import uuid4
from f0_smoke import AREA_1


def comprobar(api):
    poa, _ = api('04','/poas',201,'POST',{'anio':2002,'dependenciaId':AREA_1})
    path='/poas/'+poa['id']; data,h=api('04',path+'/programacion',200); tag=h['ETag']
    for nombre in ('Producto que avanza','Otro producto en borrador'):
        obj,h=api('04',path+'/productos',201,'POST',{'nombre':nombre},tag); tag=h['ETag']
        if nombre.startswith('Producto'): principal=obj['id']
        else: omitido=obj['id']
    actividad=path+'/actividades/'+str(uuid4()); meses=['0',None,'2.45']+[None]*9
    body={'productoId':principal,'nombre':'Atender casos','meta':'2.45','unidad':'unidad','responsable':next(r for r in data['responsables'] if r['sujeto']==api('05','/sesion',200)[0]['actor']['sujeto']), 'inicio':'2002-01-01','fin':'2002-12-31','meses':meses}
    _,h=api('04',actividad,200,'PUT',body,tag); tag=h['ETag']; detalle,_=api('04',path+'/programacion',200)
    assert detalle['actividades'][0]['meses']==meses
    _,h=api('04',path+'/actividades/'+str(uuid4()),200,'PUT',dict(body,productoId=omitido,nombre='No publicada'),tag);tag=h['ETag']
    cobertura_id=str(uuid4())
    _,h=api('04',path+'/actividades/'+cobertura_id,200,'PUT',dict(body,nombre='Cobertura',meta='80',regla='valor_final',meses=['70',None,'80']+[None]*9),tag);tag=h['ETag']
    from formulacion_srs import completar_ficha
    tag = completar_ficha(api, path, principal)
    flujo=path+'/productos/'+principal+'/transiciones'
    for accion,actor,estado in [('remitir','05','en_revision_area'),('elevar','06','en_revision_tecnica'),('aprobar_tecnico','03','aprobado_tecnico')]:
        previo=tag; result,h=api(actor,flujo,200,'POST',{'accion':accion},tag);tag=h['ETag'];assert result['estado']==estado
        api(actor,flujo,412,'POST',{'accion':accion},previo)
        api('04',actividad,409,'PUT',body,tag)
    detalle,_=api('04',path+'/programacion',200); assert sorted(p['estado'] for p in detalle['productos'])==['aprobado_tecnico','borrador']; assert detalle['plan']['estado']=='borrador'
    version=next(p['versionId'] for p in detalle['productos'] if p['id']==principal)
    assert version and all(not p['versionId'] for p in detalle['productos'] if p['id']!=principal)
    api('03',path+'/transiciones',403,'POST',{'accion':'enviar','versiones':[]},tag)
    api('05',path+'/transiciones',422,'POST',{'accion':'enviar','versiones':[]},tag)
    api('05',path+'/transiciones',409,'POST',{'accion':'enviar','versiones':[str(uuid4())]},tag)
    _,h=api('05',path+'/transiciones',200,'POST',{'accion':'enviar','versiones':[version]},tag);tag=h['ETag']
    assert any(t['id']==poa['id'] and t['accion']=='Decidir composición' for t in api('06','/bandeja',200)[0])
    assert not any(t['id']==poa['id'] and t['accion']=='Decidir composición' for t in api('08','/bandeja',200)[0])
    api('08',path+'/transiciones',403,'POST',{'accion':'aprobar_area'},tag)
    _,h=api('06',path+'/transiciones',200,'POST',{'accion':'aprobar_area'},tag);tag=h['ETag']
    assert any(t['id']==poa['id'] and t['accion']=='Consolidar POA' for t in api('03','/bandeja',200)[0])
    for accion,actor,estado in [('consolidar','03','consolidado'),('aprobar','08','aprobado'),('publicar','03','publicado')]:
        result,h=api(actor,path+'/transiciones',200,'POST',{'accion':accion,'versiones':None},tag);tag=h['ETag'];assert result['estado']==estado
    oficial,_=api('04',path+'/programacion',200)
    assert len(oficial['composiciones'])==1
    publicada=oficial['composiciones'][0]; assert (publicada['versionId'],publicada['poaVersion'],publicada['estado'])==(version,1,'publicada')
    api('03',path+'/ejecucion/cierres?periodo=2001-01-01',422,'POST',{})
    import os, subprocess
    historico=os.environ.get('SISPLAN_CI_DESECHABLE')=='1'
    if historico:
        # Datos anteriores al cierre en PostgreSQL efímero; no falsear el reloj de producción.
        eid,ev1,ev2=map(str,(uuid4(),uuid4(),uuid4()))
        subprocess.run(['psql','-Xq','-h','127.0.0.1','-p','55432','-U','sisplan','-d','sisplan','-v','ON_ERROR_STOP=1','-v','plan='+poa['id'],'-v','actividad='+actividad.rsplit('/',1)[1],'-v','ejec='+eid,'-v','a='+ev1,'-v','b='+ev2],input="""BEGIN;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';SET LOCAL sisplan.emisor='fixture';SET LOCAL sisplan.sujeto='fixture';
SELECT set_config('sisplan.emisor',responsable_emisor,true),set_config('sisplan.sujeto',responsable_sujeto,true) FROM sisplan.poa_actividad WHERE id=:'actividad';
INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes) VALUES(gen_random_uuid(),'2002-01-01','UTC','{}',current_date-1,current_date,now()+interval '1 day',now()-interval '1 day',now()+interval '1 day');
INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='2002-01-01';
INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado) VALUES (:'ejec',:'plan',:'actividad','2002-03-01',2,'Dos casos');
INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia) VALUES (:'a',:'ejec',1,'acta','Primera'),(:'b',:'ejec',2,'acta','Segunda');
INSERT INTO sisplan.poa_archivo_evidencia(evidencia_id,contenido) VALUES (:'a',decode('01','hex'));COMMIT;""",text=True,env={**os.environ,'PGPASSWORD':os.environ['SISPLAN_DB_PASSWORD']},check=True)
    if historico:
        from continuidad_srs import comprobar_continuidad
        comprobar_continuidad(api,path,principal,omitido,body)
        ejecucion=path+'/ejecucion'
        soporte=ejecucion+'/evidencias/'+ev1
        consulta_auditor=api('07',ejecucion,200)[0]
        assert {e['id'] for a in consulta_auditor['avances'] for e in a['evidencias']}=={ev1,ev2}
        archivo,cabeceras=api('07',soporte+'/archivo',200)
        assert archivo==b'\x01' and 'no-store' in cabeceras['Cache-Control']
        correcciones=api('07',soporte+'/correcciones',200)[0]
        assert correcciones==[]
        api('07',ejecucion+'/avances',403,'POST',dict(actividadId=actividad.rsplit('/',1)[1],periodo='2002-03-01',valor=1,resultado='No se guarda'))
        api('07',ejecucion+'/evidencias',403,'POST',dict(ejecucionId=eid,tipo='acta',referencia='No se guarda'))
        api('07',soporte+'/revision',403,'POST',dict(estado='validada'))
        api('07',soporte+'/correcciones',403,'POST',dict(accion='solicitar',detalle='No se guarda',campo='referencia',valor='Otra acta'))
        api('07',ejecucion+'/regularizaciones',403,'POST',dict(cierreId=str(uuid4()),evidenciaId=ev1,periodoResolucion='2003-01-01',decision='validada',motivo='No se guarda'))
        for metodo in ('PUT','PATCH','DELETE'):
            for recurso in ('/revision','/archivo'):
                api('07',soporte+recurso,405,metodo,dict(referencia='Otra acta'))
        from f0_smoke import B
        for recurso in (ejecucion,soporte+'/archivo',soporte+'/correcciones'):
            api('10',recurso,404,institution=B)
        assert api('07',ejecucion,200)[0]==consulta_auditor
        assert api('07',soporte+'/correcciones',200)[0]==correcciones
        assert api('07',soporte+'/archivo',200)[0]==archivo
        print('RF003 POA PASS: Auditor consulta dos soportes y archivo; cinco escrituras denegadas, verbos alternativos no disponibles, expediente e historial intactos y otra institución excluida.')
        def tareas(actor, evidencia=ev1):
            return [x['accion'] for x in api(actor,'/bandeja',200)[0] if x['id']==evidencia]
        assert tareas('06')==['Revisar evidencia'] and tareas('12')==tareas('07')==[]
        from reprogramacion_srs import solicitar
        saldo=solicitar(api,path,actividad.rsplit('/',1)[1])
        ruta=path+'/ejecucion/evidencias/'+ev1+'/correcciones'
        def paso(actor,accion,detalle,estado=201,exp=None,r=ruta,**extra):
            return api(actor,r,estado,'POST',dict(accion=accion,detalle=detalle,expediente=exp,**extra))[0]
        api('06',ruta.removesuffix('/correcciones')+'/revision',200,'POST',{'estado':'observada','observacion':'Firma ilegible'})
        api('05',ruta,422,'POST',dict(accion='solicitar',detalle='Cambio sin delimitar'))
        api('05',ruta,422,'POST',dict(accion='solicitar',detalle='Tipo no permitido',campo='tipo',valor='video'))
        api('05',ruta,409,'POST',dict(accion='solicitar',detalle='No sustituir soporte binario',campo='tipo',valor='contrato'))
        api('05',ruta,400,'POST',dict(accion='solicitar',detalle='JSON desconocido',campo='referencia',valor='x',campoNoAutorizado='archivo'))
        exp=paso('05','solicitar','Sustituir referencia ilegible por el acta firmada',campo='referencia',valor='Acta firmada 17')['expediente']
        tipo_ruta=ruta.replace(ev1,ev2)
        # RF-029. El primer soporte conserva su trámite mientras el segundo se retira y se presenta de nuevo.
        independiente = api('07',ruta,200)[0]
        original = api('07',ejecucion,200)[0]['avances']
        for remitir in (False,True):
            solicitud=paso('05','solicitar','Revisar el tipo',r=tipo_ruta,campo='tipo',valor='contrato')['expediente']
            if remitir:
                paso('06','remitir','Conforme',exp=solicitud,r=tipo_ruta)
            assert api('05',tipo_ruta,200)[0][-1]['puedeRetirar']
            assert not api('06',tipo_ruta,200)[0][-1]['puedeRetirar']
            paso('06','retirar','No soy solicitante',403,solicitud,tipo_ruta)
            paso('12','retirar','Otra área',409,solicitud,tipo_ruta)
            paso('05','retirar','Otro soporte',409,solicitud)
            paso('05','retirar','  ',422,solicitud,tipo_ruta)
            paso('05','retirar','Otro tipo',422,solicitud,tipo_ruta,campo='tipo',valor='pdf')
            retiro=paso('05','retirar','Mantener el acta',201,solicitud,tipo_ruta)
            assert retiro['paso']==(3 if remitir else 2)
            paso('05','retirar','Repetida',409,solicitud,tipo_ruta)
            paso('06','remitir','Tardía',409,solicitud,tipo_ruta)
            paso('03','autorizar','Tardía',409,solicitud,tipo_ruta)
            historia=[e for e in api('07',tipo_ruta,200)[0] if e['expediente']==solicitud]
            assert [e['accion'] for e in historia]==(['solicitar','remitir','retirar'] if remitir else ['solicitar','retirar'])
            assert all(e['campo']=='tipo' and e['valor']=='contrato' and e['fecha'] for e in historia)
            assert historia[-1]['sujeto']==historia[0]['sujeto'] and historia[-1]['detalle']=='Mantener el acta'
            assert not any(e['puedeRetirar'] for e in api('05',tipo_ruta,200)[0])
            assert api('07',ruta,200)[0]==independiente and api('07',ejecucion,200)[0]['avances']==original
            assert tareas('03',ev2)==tareas('06',ev2)==['Revisar evidencia']
        print('RF029 corrección PASS: retirada antes y después de remisión, historial y evidencia conservados.')
        tipo_exp=paso('05','solicitar','Corregir tipo de soporte sin adjunto',r=tipo_ruta,campo='tipo',valor='contrato')['expediente']
        paso('06','denegar','Se conserva el tipo de soporte original',exp=tipo_exp,r=tipo_ruta)
        paso('05','retirar','Ya denegada',409,tipo_exp,tipo_ruta)
        assert tareas('06')==['Revisar solicitud de corrección'] and tareas('03')==[]
        paso('03','autorizar','Sin remisión',409,exp)
        paso('06','remitir','Comprobada la incidencia',201,exp)
    corte=path+'/ejecucion/cierres?periodo=2002-01-01'
    acciones={actividad.rsplit('/',1)[1]:'Revisar los expedientes pendientes',cobertura_id:'Verificar cobertura con la unidad responsable'}
    pendientes=api('03',corte,422,'POST',{})[0]['pendientes']
    assert {p['id'] for p in pendientes}==set(acciones) and all(p['nombre'] for p in pendientes)
    api('03',corte,422,'POST',{cobertura_id:acciones[cobertura_id]})
    assert api('03',path+'/ejecucion',200)[0]['cierres']==[]
    cierre,_=api('03',corte,201,'POST',acciones); filas=cierre['resultado']['actividades'];assert len(filas)==2 and all(f['productoVersionId']==version for f in filas)
    assert {f['actividadId']:f['accionCorrectiva'] for f in filas}==acciones
    por_id={f['actividadId']:f for f in filas}; assert por_id[actividad.rsplit('/',1)[1]]['programado']==2.45
    cobertura=por_id[cobertura_id]; assert (cobertura['programado'],cobertura['regla'],cobertura['sinReporte'],cobertura['cumplimientoVerificado'])==(80,'valor_final',True,0)
    api('03',path+'/ejecucion/cierres?periodo=2002-01-01',409,'POST',{})
    anual=path+'/ejecucion/cierre-anual'
    api('03',anual,409,'POST',{})
    for mes in ('04','07','10'): api('03',path+'/ejecucion/cierres?periodo=2002-'+mes+'-01',201,'POST',{})
    api('05',anual,403,'POST',{})
    consolidado,_=api('03',anual,201,'POST',{}); consulta,_=api('04',anual,200)
    assert consulta==consolidado and len(consulta['trimestres'])==4 and consulta['trimestres'][0]['id']==cierre['id']
    assert consulta['trimestres'][0]['resultado']==cierre['resultado']
    if historico:
        decisiones={r['estado']:r for r in consulta['reprogramacionesAlConsolidar']}
        assert decisiones['rechazada']['original']==2.45 and decisiones['rechazada']['cantidad']==0.45 and decisiones['retirada']['original']==80
    resumen={x['actividadId']:x for x in consulta['actividadesAnuales']};assert resumen[cobertura_id]['programado']==80 and resumen[cobertura_id]['verificado']==0 and resumen[cobertura_id]['cumplimientoVerificado']==0
    assert resumen[actividad.rsplit('/',1)[1]]['programado']==2.45 and len(resumen)==2
    api('03',anual,409,'POST',{})
    if historico:
        # Sin expediente previo, el segundo soporte sigue pendiente: ni el cierre ni una
        # autorización para el primer soporte habilitan al aportante para corregirlo.
        paso('05','solicitar','Corregir segundo soporte tras el cierre',409,None,ruta.replace(ev1,ev2),campo='tipo',valor='contrato')
        paso('05','solicitar','Solicitud tardía',409,campo='referencia',valor='Otra acta')
        assert tareas('04')==['Decidir corrección'] and tareas('03',ev2)==['Regularizar evidencia']
        paso('04','autorizar','Solo sustituir la referencia del acta',201,exp)
        paso('05','retirar','Ya autorizada',409,exp)
        assert tareas('05')==['Corregir evidencia'] and tareas('04')==[]
        paso('05','corregir','Valor no autorizado',409,exp,campo='referencia',valor='Acta ajena')
        paso('05','corregir','Acta ajena',409,exp,ruta.replace(ev1,ev2))
        paso('05','corregir','Acta firmada 17',201,exp,campo='referencia',valor='Acta firmada 17')
        paso('05','corregir','Segundo intento',409,exp)
        paso('06','validar','Firma cotejada',201,exp)
        paso('05','retirar','Ya validada',409,exp)
        eventos,_=api('04',ruta,200)
        assert [e['accion'] for e in eventos]==['solicitar','remitir','autorizar','corregir','validar'] and eventos[3]['detalle']=='Acta firmada 17'
        assert all((e['campo'],e['valor'])==('referencia','Acta firmada 17') and e['emisor'] and e['sujeto'] for e in eventos)
        actual=api('04',path+'/ejecucion',200)[0]['avances']
        corregida = next(e for a in actual for e in a['evidencias'] if e['id']==ev1)
        assert (corregida['referenciaOriginal'], corregida['referencia']) == ('Primera', 'Acta firmada 17')
        assert corregida['tipoOriginal'] == corregida['tipo'] == 'acta'
        print('RF043/044: expediente oportuno sobrevivió al cierre anual, solo el original admitió la corrección, con historia de cinco actos.')
        reg=path+'/ejecucion/regularizaciones'; decision=dict(cierreId=cierre['id'],evidenciaId=ev1,periodoResolucion='2003-01-01',decision='validada',motivo='Acta cotejada')
        bandeja='/poas/pendientes-de-cierre'
        api('05',bandeja,403)
        pendientes,_=api('03',bandeja,200)
        propios={x['evidenciaId']:x for x in pendientes if x['poaId']==poa['id']}
        assert set(propios)=={ev1,ev2} and propios[ev1]['periodoOrigen']=='2002-03-01'
        assert propios[ev1]['estadoAlCierre']=='observada' and propios[ev1]['aportanteAlCierre']==api('05','/sesion',200)[0]['actor']['sujeto']
        assert propios[ev1]['observacion']=='Firma ilegible' and propios[ev2]['estadoAlCierre']=='presentada' and propios[ev2]['aportanteAlCierre'] is None
        assert propios[ev1]['producto']=='Producto que avanza' and propios[ev1]['actividad']=='Atender casos'
        api('05',reg,403,'POST',decision);api('03',reg,201,'POST',decision);api('03',reg,409,'POST',decision)
        pendientes,_=api('03',bandeja,200)
        assert [x['evidenciaId'] for x in pendientes if x['poaId']==poa['id']]==[ev2]
        assert tareas('03')==[] and tareas('03',ev2)==['Regularizar evidencia']
        api('03',reg,201,'POST',dict(decision,evidenciaId=ev2)); historial,_=api('04',path+'/ejecucion',200); eventos=historial['regularizaciones'];assert [(e['diferenciaValor'],e['verificadoRegularizado']) for e in eventos]==[(0,0),(2,2)]
        assert api('05',saldo,200)[0]==dict(programado=2.45,reconocido=2,reservado=0,disponible=0.45)
        assert all(e['periodoOrigen']=='2002-03-01' and e['verificadoOriginal']==0 and e['sujeto'] for e in eventos)
        assert api('04',anual,200)[0]==consulta and historial['cierres'][0]['resultado']==cierre['resultado']; print('RF057: dos decisiones tras el cierre anual, una acreditación al origen, cierres originales intactos.')
    print('Anual: cuatro cierres oficiales conservados, sin doble consolidación ni promedio global inventado.')
    print('Composición: selección inválida rechazada; autorización de Área e institucional antes de publicar.')
    print('RF018/023/025: producto aprobado sin arrastrar el otro; cronograma y bloqueo de edición verificados.')
