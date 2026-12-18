"""RF-050: usar la cuenta sin afiliación únicamente en la base aislada."""
import os
import subprocess


def comprobar(api, path, actividad, version):
    def fixture(sql):
        subprocess.run(['psql', '-Xq', '-h', '127.0.0.1', '-p', '55432', '-U', 'sisplan', '-d', 'sisplan',
                        '-v', 'ON_ERROR_STOP=1', '-v', 'actividad='+actividad, '-v', 'version='+version],
                       input=sql, text=True, check=True, env={**os.environ,'PGPASSWORD':os.environ['SISPLAN_DB_PASSWORD']})
    fixture("""BEGIN;
    SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';
    SET LOCAL sisplan.emisor='fixture'; SET LOCAL sisplan.sujeto='fixture';
    INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol)
    SELECT responsable_emisor,'30000000-0000-4000-8000-000000000015',institucion_id,'Involucrado'
    FROM sisplan.poa_actividad WHERE id=:'actividad';
    INSERT INTO sisplan.poa_participacion(actividad_id,version_id,emisor,sujeto)
    SELECT id,:'version',responsable_emisor,'30000000-0000-4000-8000-000000000015'
    FROM sisplan.poa_actividad WHERE id=:'actividad';
    INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes)
    VALUES(gen_random_uuid(),'2315-01-01','UTC','{}',current_date-1,current_date,now()+interval '1 day',now(),now()+interval '1 day');
    INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='2315-01-01';
    COMMIT;""")
    for ruta in ['/peis','/poas','/auditoria','/bandeja',path+'/programacion',path+'/ejecucion']:
        api('sinMembresia',ruta,403)
    api('sinMembresia',path+'/transiciones',403,'POST',{'accion':'aprobar'})
    ruta='/mis-actividades'
    tarea,=api('sinMembresia',ruta,200)[0]
    assert tarea['actividadId']==actividad and not tarea['avances'] and not tarea['puedeAvanzar']
    datos=dict(actividadId=actividad,periodo='2315-03-01',valor=3,resultado='Entrega autorizada')
    avances=path+'/ejecucion/avances'
    api('sinMembresia',avances,404,'POST',datos)
    fixture("UPDATE sisplan.poa_participacion SET avanzar=true WHERE actividad_id=:'actividad';")
    otro = next('/poas/' + p['id'] for p in api('07','/poas',200)[0] if p['anio'] == 2313)
    ajena = api('07',otro + '/programacion',200)[0]['actividades'][0]['id']
    api('sinMembresia',otro + '/ejecucion/avances',404,'POST',dict(datos,actividadId=ajena,periodo='2313-03-01'))
    avance=api('sinMembresia',avances,201,'POST',datos)[0]
    evidencia=dict(ejecucionId=avance['id'],tipo='acta',referencia='Acta del involucrado')
    api('sinMembresia',path+'/ejecucion/evidencias',404,'POST',evidencia)
    fixture("UPDATE sisplan.poa_participacion SET evidenciar=true WHERE actividad_id=:'actividad';")
    api('sinMembresia',path+'/ejecucion/evidencias',201,'POST',evidencia)
    aporte,=api('sinMembresia',ruta,200)[0][0]['avances']
    assert aporte['id']==avance['id'] and aporte['evidencias'][0]['referencia']==evidencia['referencia']
    from f0_interfaz import entrar_como, etapa_chromium
    from playwright.sync_api import sync_playwright, expect
    with sync_playwright() as pw, etapa_chromium('consultar aportes del involucrado y revocar su asignación'):
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={'width':390,'height':844})
        entrar_como(page,os.environ['SISPLAN_F0_PASSWORD'],os.environ['SISPLAN_F0_TOTP_SEED'],'sin-membresia','Involucrado')
        expect(page.get_by_role('heading',name='Mis actividades')).to_be_visible()
        expect(page.get_by_text('Acta del involucrado',exact=False)).to_be_visible()
        expect(page.get_by_role('link',name='Planes operativos')).to_have_count(0)
        page.get_by_label('Referencia',exact=True).fill('Constancia adicional de entrega')
        page.get_by_role('button',name='Guardar referencia').click()
        expect(page.get_by_text('Constancia adicional de entrega',exact=False)).to_be_visible()
        fixture("UPDATE sisplan.poa_participacion SET activa=false WHERE actividad_id=:'actividad';")
        page.reload()
        expect(page.get_by_text('No tienes actividades asignadas en esta institución.')).to_be_visible()
        browser.close()
    assert api('sinMembresia',ruta,200)[0]==[]
    api('sinMembresia',path+'/ejecucion/evidencias',404,'POST',evidencia)
    fixture("UPDATE sisplan.membresia SET activa=false WHERE sujeto='30000000-0000-4000-8000-000000000015' AND rol='Involucrado';")
    print('RF050: actividad propia, permisos independientes, historial denegado y revocación verificados.')
