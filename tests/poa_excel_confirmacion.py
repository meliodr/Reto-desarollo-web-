"""Prueba HTTP en una BD desechable, tras previsualizar la matriz POA TI 2026."""
from hashlib import sha256
import json
from urllib.request import Request, urlopen
from f0_smoke import A, AREA_1


def probar_archivo(api, base, token, archivo):
    datos = archivo.read_bytes()
    assert sha256(datos).hexdigest() == 'e70eaeed1c81c0db822877fdb539f9f111a56acfb543fb6f08cbb8b77f5c40d8', 'La matriz de referencia cambió'
    plan, _ = api('04', '/poas', 201, 'POST', {'anio': 2026, 'dependenciaId': AREA_1})
    path = '/poas/' + plan['id']
    etag = api('04', path+'/programacion', 200)[1]['ETag']
    req = Request(base+path+'/excel', data=datos, headers={
        'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Authorization':'Bearer '+token, 'X-Institucion-Id': A, 'If-Match':etag})
    with urlopen(req, timeout=15) as res:
        assert res.status == 200
        carga = json.load(res)
    revision = carga['revision']
    assert len(revision['filas']) == 11 and not carga['confirmada']
    assert all(any(i['fila']==f['filaExcel'] and i['campo']=='actividad' for i in revision['incidencias']) for f in revision['filas'] if not f['actividad'])
    assert [f['filaExcel'] for f in revision['filas'] if f['codigo']=='8']==[19,20]
    assert {i['fila'] for i in revision['incidencias'] if i['campo']=='código'}=={19,20}
    assert carga['requiereMotivoDestino']
    assert any(i['campo'] == 'destino' for i in revision['incidencias'])
    # El directorio de RF-005 es simulado. Ningún texto de origen asigna una cuenta.
    for fila in revision['filas']:
        incidencias = [i for i in revision['incidencias'] if i['fila'] == fila['filaExcel']]
        assert any(i['campo'] == 'responsable' and 'Sin coincidencia' in i['causa'] for i in incidencias)
        assert sum(i['campo'] == 'involucrados' for i in incidencias) == len(fila['referenciasInvolucrados'])
    assert api('04', path + '/excel', 200)[0]['revision'] == revision
    comprobar(api, path, carga, etag)
    return path

def comprobar(api,path,carga,etag):
    detalle,_=api('04',path+'/programacion',200)
    fuente=carga['revision']['filas']; cuenta=detalle['responsables'][0]
    # Correcciones controladas para el ensayo. No representan decisiones del dueño de la matriz.
    filas=[dict(filaExcel=f['filaExcel'],codigo=str(f['filaExcel']),producto=f"Producto de ensayo {f['filaExcel']}",actividad=f"Actividad de ensayo {f['filaExcel']}",unidad='unidad',meta='1',meses=['0',None,'1']+[None]*9,regla='acumulativa',responsable=cuenta,inicio='2026-01-01',fin='2026-12-31') for f in fuente]
    for original, fila in zip(fuente, filas):
        fila['participantes'] = [dict(origen=nombre, motivoExclusion='Fila de ensayo sin acceso asignado')
                                 for nombre in original['referenciasInvolucrados']]
    motivo = 'Ensayo de carga con el destino institucional simulado en CI.'
    ruta=f"{path}/excel/{carga['id']}/confirmar"
    api('04',ruta,422,'POST',{'motivoDestino':motivo,'filas':filas[:-1]},etag)
    api('04', ruta, 422, 'POST', {'filas': filas}, etag)
    repetidas = [dict(f, codigo='8') if f['filaExcel'] in (19, 20) else f for f in filas]
    error, _ = api('04', ruta, 422, 'POST', {'motivoDestino': motivo, 'filas': repetidas}, etag)
    assert 'fila 20: código' in error['errors']
    assert not api('04', path + '/excel', 200)[0]['confirmada']
    assert not api('04', path + '/programacion', 200)[0]['productos']
    for campo, invalido in [('actividad', ' '), ('unidad','unidad-inexistente'),('responsable',dict(cuenta,sujeto='sin-membresia'))]:
        ultima=dict(filas[-1], **{campo:invalido})
        error,_=api('04',ruta,422,'POST',{'motivoDestino':motivo,'filas':filas[:-1]+[ultima]},etag)
        assert isinstance(error,dict) and f"fila {ultima['filaExcel']}: {campo}" in error['errors'], error
        assert not api('04',path+'/excel',200)[0]['confirmada']
        assert api('04',path+'/programacion',200)[0]['productos']==[]
    api('04',ruta,422,'POST',{'motivoDestino':motivo,'filas':filas[:-1]+[dict(filas[-1],meta='2')]},etag)
    assert api('04',path+'/programacion',200)[0]['productos']==[]
    r,h=api('04',ruta,200,'POST',{'motivoDestino':motivo,'filas':filas},etag);assert r['incorporadas']==len(fuente)
    datos,_=api('04',path+'/programacion',200);assert len(datos['productos'])==len(datos['actividades'])==len(fuente);assert all(p['estado']=='borrador' for p in datos['productos']);assert all(a['meses'][:3]==['0',None,'1'] for a in datos['actividades']);assert api('04',path+'/excel',200)[0]['confirmada']
    api('04',ruta,409,'POST',{'motivoDestino':motivo,'filas':filas},h['ETag']);print('Excel: error en última fila revierte todo; correcciones explícitas incorporadas una sola vez, sin aprobar.')
    producto = datos['productos'][0]
    errors, _ = api('04', path + '/productos/' + producto['id'] + '/transiciones', 422,
                    'POST', {'accion': 'remitir'}, h['ETag'])
    assert {'descripcion', 'responsablePrincipal'} <= set(errors['errors'])
    assert any(campo.endswith('.medioVerificacion') for campo in errors['errors'])
    despues, revision = api('04', path + '/programacion', 200)
    assert revision['ETag'] == h['ETag'] and all(p['estado'] == 'borrador' for p in despues['productos'])
    print('RF018: la importación conserva la captura parcial, pero no permite remitir fichas incompletas.')
