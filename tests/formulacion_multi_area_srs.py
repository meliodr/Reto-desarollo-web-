"""RF-002: dos responsables formulan con acceso separado en un POA anual."""
import os
import subprocess
from uuid import uuid4

from f0_smoke import AREA_1, AREA_2, B


def revision_concurrente(version):
    # La API ordinaria no permite editar un producto técnico en revisión.
    nueva = str(uuid4())
    subprocess.run(['psql', '-Xq', '-h', '127.0.0.1', '-p', '55432', '-U', 'sisplan', '-d', 'sisplan',
                    '-v', 'ON_ERROR_STOP=1', '-v', 'anterior=' + version, '-v', 'nueva=' + nueva],
                   input="""BEGIN;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';
SET LOCAL sisplan.emisor='fixture'; SET LOCAL sisplan.sujeto='fixture';
INSERT INTO sisplan.poa_producto_version(id,poa_id,producto_id,numero,contenido)
SELECT :'nueva',poa_id,producto_id,numero+1,contenido FROM sisplan.poa_producto_version WHERE id=:'anterior';
COMMIT;""", text=True, check=True, env={**os.environ, 'PGPASSWORD': os.environ['SISPLAN_DB_PASSWORD']})
    return nueva


def comprobar(api):
    anio = 2001
    plan, _ = api('05', '/poas', 201, 'POST', {'anio': anio})
    ruta = '/poas/' + plan['id']
    _, cabecera = api('04', ruta + '/programacion', 200)
    etag = cabecera['ETag']
    api('12', ruta + '/programacion', 404)
    api('05', ruta + '/areas/' + AREA_2, 403, 'PUT', {}, etag)
    api('04', ruta + '/areas/' + str(uuid4()), 422, 'PUT', {}, etag)
    api('04', ruta + '/areas/' + AREA_2, 412, 'PUT', {}, '"anterior"')
    _, inscrita = api('04', ruta + '/areas/' + AREA_2, 201, 'PUT', {}, etag)
    api('04', ruta + '/areas/' + AREA_2, 409, 'PUT', {}, inscrita['ETag'])
    for actor in ('04','05','12'):
        api(actor, ruta, 409, 'DELETE', etag=inscrita['ETag'])
    api('12', '/poas', 409, 'POST', {'anio': anio})
    assert [p['id'] for p in api('12', '/poas', 200)[0] if p['anio'] == anio] == [plan['id']]
    api('10', ruta + '/programacion', 404, institution=B)

    def crear(actor, area):
        datos, revision = api(actor, ruta + '/programacion', 200)
        assert datos['plan']['multiArea'] and datos['plan']['dependenciaId'] == area
        assert [a['id'] for a in datos['areasFormulacion']] == [area]
        producto, nueva = api(actor, ruta + '/productos', 201, 'POST',
                             {'nombre': f'Producto del área {actor}'}, revision['ETag'])
        assert producto['dependenciaId'] == area
        actividad = dict(productoId=producto['id'], nombre=f'Actividad del área {actor}', meta='1', unidad='unidad',
                         meses=['0.5', '0.25', '0.25'] + [None] * 9, responsable=datos['responsables'][0], inicio='2001-01-01', fin='2001-12-31')
        aid = str(uuid4())
        api(actor, ruta + '/actividades/' + aid, 200, 'PUT', actividad, nueva['ETag'])
        return producto, aid, actividad

    primero, aid1, actividad1 = crear('05', AREA_1)
    segundo, aid2, actividad2 = crear('12', AREA_2)
    _, h = api('12', ruta + '/programacion', 200)
    desechable, alta = api('12', ruta + '/productos', 201, 'POST', {'nombre':'Temporal'}, h['ETag'])
    item = ruta + '/productos/' + desechable['id']
    tarea = ruta + '/actividades/' + str(uuid4())
    _, rev = api('12', tarea, 200, 'PUT', dict(actividad2, productoId=desechable['id']), alta['ETag'])
    api('12', item, 409, 'DELETE', etag=rev['ETag'])
    api('12', tarea, 412, 'DELETE', etag=alta['ETag'])
    api('07', tarea, 403, 'DELETE', etag=rev['ETag'])
    for recurso in (tarea, item):
        api('05', recurso, 404, 'DELETE', etag=rev['ETag'])
        _, rev = api('12', recurso, 204, 'DELETE', etag=rev['ETag'])
    vista1, h1 = api('05', ruta + '/programacion', 200)
    vista2, _ = api('12', ruta + '/programacion', 200)
    assert {p['id'] for p in vista1['productos']} == {primero['id']}
    assert {p['id'] for p in vista2['productos']} == {segundo['id']}
    assert [a['id'] for a in vista1['actividades']] == [aid1]
    assert [a['id'] for a in vista2['actividades']] == [aid2]
    api('05', ruta + '/productos/' + segundo['id'], 404, 'PUT', {'nombre': 'Intento ajeno'}, h1['ETag'])
    api('05', ruta + '/productos/' + segundo['id'] + '/historial', 404)
    api('05', ruta + '/actividades/' + aid2, 409, 'PUT', actividad1, h1['ETag'])
    api('05', ruta + '/productos', 422, 'POST', {'nombre': 'Área ajena', 'dependenciaId': AREA_2}, h1['ETag'])
    api('03', ruta + '/transiciones', 403, 'POST', {'accion': 'enviar'}, h1['ETag'])
    api('05', ruta + '/transiciones', 422, 'POST', {'accion': 'enviar'}, h1['ETag'])
    institucional, cabecera = api('04', ruta + '/programacion', 200)
    assert cabecera['ETag'] == h1['ETag']
    assert {p['dependenciaId'] for p in institucional['productos']} == {AREA_1, AREA_2}
    assert {a['id']: a['nombre'] for a in institucional['actividades']} == {aid1: actividad1['nombre'], aid2: actividad2['nombre']}
    print('RF-002 multiárea: dos responsables formularon productos y actividades separados en el mismo POA anual; '
          'las consultas y escrituras de otra área se denegaron.')

    from formulacion_srs import completar_ficha
    tag = completar_ficha(api, ruta, primero['id'])
    producto = ruta + '/productos/' + primero['id'] + '/transiciones'
    for actor, accion in [('05','remitir'), ('06','elevar'), ('03','aprobar_tecnico')]:
        _, h = api(actor, producto, 200, 'POST', {'accion':accion}, tag)
        tag = h['ETag']
    def consultar():
        return api('04', ruta + '/programacion', 200)[0]
    version = next(p['versionId'] for p in consultar()['productos'] if p['id']==primero['id'])
    def paso(actor, accion, estado=200, **args):
        nonlocal tag
        _, h = api(actor, ruta + '/transiciones', estado, 'POST', dict(accion=accion, **args), tag)
        if estado==200:
            tag=h['ETag']
    api('05', ruta + '/actividades/' + aid1, 409, 'DELETE', etag=tag)
    paso('03','enviar',403,dependenciaId=AREA_1,versiones=[version])
    paso('05','enviar',403,dependenciaId=AREA_2,versiones=[version])
    paso('05','enviar',dependenciaId=AREA_1,versiones=[version])
    paso('05','enviar',409,dependenciaId=AREA_1,versiones=[version])
    assert any(t['id']==plan['id'] and t['accion']=='Decidir composición' for t in api('06','/bandeja',200)[0])
    assert not any(t['id']==plan['id'] and t['accion']=='Decidir composición' for t in api('08','/bandeja',200)[0])
    paso('08','aprobar_area',403,dependenciaId=AREA_1)
    paso('06','aprobar_area',403,dependenciaId=AREA_2)
    paso('03','consolidar',409)
    # RF-029. El permiso se calcula por solicitante y la operación identifica el envío exacto.
    def propia():
        return api('05', ruta + '/programacion', 200)[0]['composiciones'][0]
    primera = propia()
    assert primera['puedeRetirar'] and not consultar()['composiciones'][0]['puedeRetirar']
    solicitud = primera['composicionId']
    retirar = dict(accion='retirar', composicionId=solicitud)
    api('05', ruta + '/transiciones', 428, 'POST', retirar)
    api('05', ruta + '/transiciones', 412, 'POST', retirar, '"anterior"')
    paso('05','retirar',422)
    paso('06','retirar',403,composicionId=solicitud)
    paso('12','retirar',409,composicionId=solicitud)
    paso('05','retirar',409,composicionId=solicitud,versiones=[version])
    paso('05','retirar',composicionId=solicitud)
    assert propia() == dict(primera, estado='retirada', puedeRetirar=False)
    paso('05','retirar',409,composicionId=solicitud)
    paso('06','aprobar_area',409,dependenciaId=AREA_1)
    assert not any(t['id']==plan['id'] and t['accion']=='Decidir composición' for t in api('06','/bandeja',200)[0])
    paso('05','enviar',dependenciaId=AREA_1,versiones=[version])
    paso('05','retirar',409,composicionId=solicitud)
    paso('06','devolver',dependenciaId=AREA_1,motivo='Revisar selección')
    assert not any(t['id']==plan['id'] and t['accion']=='Decidir composición' for t in api('06','/bandeja',200)[0])
    assert any(t['id']==plan['id'] and t['accion']=='Reenviar composición' for t in api('05','/bandeja',200)[0])
    paso('05','enviar',dependenciaId=AREA_1,versiones=[version])
    observada = consultar()['composiciones'][1]
    assert observada['estado']=='observada'
    paso('05','retirar',409,composicionId=observada['composicionId'])
    if os.environ.get('SISPLAN_CI_DESECHABLE') == '1':
        anterior = version
        version = revision_concurrente(anterior)
        paso('06','aprobar_area',409,dependenciaId=AREA_1)
        paso('03','consolidar',409)
        paso('06','devolver',dependenciaId=AREA_1,motivo='La versión cambió')
        paso('05','enviar',409,dependenciaId=AREA_1,versiones=[anterior])
        paso('05','enviar',dependenciaId=AREA_1,versiones=[version])
    paso('06','aprobar_area',dependenciaId=AREA_1)
    assert any(t['id']==plan['id'] and t['accion']=='Consolidar POA' for t in api('03','/bandeja',200)[0])
    paso('03','publicar',409)
    paso('03','consolidar')
    consolidada = propia()
    assert consolidada['puedeRetirar']
    antes = consultar()
    paso('05','retirar',composicionId=consolidada['composicionId'], motivo='Revisar el alcance')
    despues = consultar()
    assert despues['plan']['estado']=='formulacion'
    assert despues['productos']==antes['productos'] and despues['actividades']==antes['actividades']
    assert despues['composiciones'][1:]==antes['composiciones'][1:]
    evento = despues['historial'][0]
    assert evento['accion']=='retirar' and evento['composicionId']==consolidada['composicionId']
    assert evento['motivo']=='Revisar el alcance' and evento['fecha'] and evento['sujeto'].endswith('05')
    paso('08','aprobar',409)
    paso('03','consolidar',409)
    paso('05','enviar',dependenciaId=AREA_1,versiones=[version])
    paso('06','aprobar_area',dependenciaId=AREA_1)
    paso('03','consolidar')
    definitiva = propia()['composicionId']
    paso('08','aprobar')
    assert not propia()['puedeRetirar']
    paso('05','retirar',409,composicionId=definitiva)
    paso('03','publicar')
    paso('05','retirar',409,composicionId=definitiva)
    publicado=consultar()
    assert publicado['plan']['estado']=='publicado'
    assert [c['versionId'] for c in publicado['composiciones'] if c['poaVersion']==1]==[version]
    assert next(p['estado'] for p in publicado['productos'] if p['id']==segundo['id'])=='borrador'
    historico = os.environ.get('SISPLAN_CI_DESECHABLE') == '1'
    if historico:
        subprocess.run(['psql', '-Xq', '-h', '127.0.0.1', '-p', '55432', '-U', 'sisplan', '-d', 'sisplan',
                        '-v', 'ON_ERROR_STOP=1', '-v', 'plan=' + plan['id'], '-v', 'actividad=' + aid1],
                       input="""BEGIN;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';
SELECT set_config('sisplan.emisor',responsable_emisor,true),set_config('sisplan.sujeto',responsable_sujeto,true)
FROM sisplan.poa_actividad WHERE id=:'actividad';
INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado) VALUES
(gen_random_uuid(),:'plan',:'actividad','2001-01-01',0.5,'Validado con dos actas'),
(gen_random_uuid(),:'plan',:'actividad','2001-02-01',0.25,'Sin soporte'),
(gen_random_uuid(),:'plan',:'actividad','2001-03-01',0.25,'Por revisar');
INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia,estado)
SELECT gen_random_uuid(),id,n,'acta','Acta '||n,CASE WHEN periodo='2001-01-01' THEN 'validada' ELSE 'presentada' END
FROM sisplan.poa_ejecucion CROSS JOIN generate_series(1,2) n WHERE actividad_id=:'actividad' AND periodo<>'2001-02-01';
COMMIT;""", text=True, check=True, env={**os.environ, 'PGPASSWORD': os.environ['SISPLAN_DB_PASSWORD']})
    corte,_=api('03',ruta+'/ejecucion/cierres?periodo=2001-01-01',201,'POST',{aid1:'Completar la meta del área'})
    assert [(a['actividadId'],a['programado']) for a in corte['resultado']['actividades']]==[(aid1,1)]
    if historico:
        fila = corte['resultado']['actividades'][0]
        assert (fila['declarado'], fila['verificado'], fila['pendientes']) == (1, 0.5, 2)
        assert (fila['cumplimientoDeclarado'], fila['cumplimientoVerificado']) == (100, 50)
        assert sorted((p['valor'], len(p['evidencias'] or [])) for p in fila['detallePendiente']) == [(0.25, 0), (0.25, 2)]
    print('RF024-027: decisión por área, versión publicada y cierre sin el borrador de la segunda área.')
