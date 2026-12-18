"""RF-005/006/007/051. Base desechable con fixtures-f0.sql y directorio_acceso.sql."""
import json
import sys
from pathlib import Path
from uuid import uuid4

from f0_smoke import AREA_1, AREA_2, B, INACTIVA
from f2_f3_avance import requests
from formulacion_srs import completar_ficha

MIEMBROS = '/administracion/accesos/miembros'
RUTA = '/administracion/accesos/solicitudes'
DIRECTORIO = '/organizacion/directorio'


def sujeto(numero):
    return f'30000000-0000-4000-8000-{numero:012d}'


def solicitud(numero, operacion, **perfil):
    return dict(objetivoEmisor='http://127.0.0.1:8080/realms/sisplan', objetivoSujeto=sujeto(numero),
                operacion=operacion, motivo='Ensayo de gestión institucional', **perfil)


def decidir(api, identificador, aprobar=True):
    url = f'{RUTA}/{identificador}/decision'
    datos = dict(aprobar=aprobar, observacion='Decisión del ensayo')
    api('02', url, 403, 'POST', datos)
    api('01', url, 200, 'POST', datos)
    api('01', url, 404, 'POST', datos)


def cambiar(api, datos, aprobar=True):
    identificador = api('02', RUTA, 201, 'POST', datos)[0]['id']
    decidir(api, identificador, aprobar)
    return identificador


def directorio(api):
    todos = api('02', DIRECTORIO, 200)[0]
    area = api('05', DIRECTORIO, 200)[0]
    assert len(area) == 1 and area[0]['dependenciaId'] == AREA_1
    assert area[0]['sujeto'] == sujeto(4) and area[0]['centroCosto'] == 'CC-101'
    assert any(p['encargado'] and p['nivel'] == 1 and p['cargo'] == 'Directora' for p in todos)
    assert {p['sujeto'] for p in todos if not p['activo']} == {sujeto(17), sujeto(18)}
    assert api('14', DIRECTORIO, 200)[0] == todos
    assert {p['sujeto'] for p in api('14', DIRECTORIO, 200, institution=B)[0]} == {sujeto(10)}
    api('04', DIRECTORIO, 403, institution=B)
    for metodo in ('POST', 'PUT', 'PATCH', 'DELETE'):
        api('02', DIRECTORIO, 405, metodo, {'nombre': 'Modificación no permitida'})
    return todos


def paginacion(api):
    api('01', RUTA + '?pagina=0', 422)
    primero, cabeceras = api('01', RUTA, 200)
    pendiente = primero[0]
    assert pendiente['motivo'] == 'Pendiente RF-051' and pendiente['estado'] == 'pendiente'
    assert len(primero) == 25 and cabeceras.get('X-Hay-Mas') == 'true'
    ids = {s['id'] for s in primero}
    for pagina in range(2, 10):
        datos, cabeceras = api('01', f'{RUTA}?pagina={pagina}', 200)
        assert all(s['estado'] == 'rechazada' and s['creadaEn'] > pendiente['creadaEn'] for s in datos)
        ids.update(s['id'] for s in datos)
    assert len(ids) == 201 and not cabeceras.get('X-Hay-Mas')
    assert any(item['id'] == pendiente['id'] and item['ruta'] == '/accesos'
               for item in api('01', '/bandeja', 200)[0])
    decidir(api, pendiente['id'], False)
    assert not any(item['id'] == pendiente['id'] for item in api('01', '/bandeja', 200)[0])


def perfiles(api):
    api('04', MIEMBROS, 403)
    miembros = api('02', MIEMBROS, 200)[0]
    assert not any(m['sujeto'] in {sujeto(n) for n in (1, 2, 10, 17, 18)} for m in miembros)
    antes = api('02', RUTA, 200)[0]
    api('02', RUTA, 422, 'POST', solicitud(2, 'deshabilitar'))
    api('02', RUTA, 404, 'POST', solicitud(1, 'deshabilitar'))
    assert api('02', RUTA, 200)[0] == antes
    alta = solicitud(16, 'asignar', rol='DirectorArea', dependenciaId=AREA_2, permisoPei=True,
                     permisoPoa=True, soloLectura=False, responsabilidad='Revisión en Tecnología')
    for numero in (10, 17, 18, 99):
        api('02', RUTA, 404, 'POST', dict(alta, objetivoSujeto=sujeto(numero)))
    for area in (INACTIVA, '00000000-0000-4000-8000-000000000201'):
        api('02', RUTA, 404, 'POST', dict(alta, dependenciaId=area))
    for invalido in (dict(rol='SuperAdministrador', dependenciaId=None), dict(dependenciaId=None),
                     dict(permisoPoa=False), dict(responsabilidad=' ')):
        api('02', RUTA, 422, 'POST', dict(alta, **invalido))
    identificador = api('02', RUTA, 201, 'POST', alta)[0]['id']
    assert next(m for m in api('02', MIEMBROS, 200)[0] if m['sujeto'] == sujeto(16))['rol'] is None
    decidir(api, identificador)
    asignada = next(m for m in api('02', MIEMBROS, 200)[0] if m['sujeto'] == sujeto(16))
    assert asignada['rol'] == 'DirectorArea' and asignada['dependenciaId'] == AREA_2
    nuevo = dict(alta, operacion='modificar', rol='ResponsableArea', dependenciaId=AREA_1)
    cambiar(api, nuevo, False)
    assert asignada == next(m for m in api('02', MIEMBROS, 200)[0] if m['sujeto'] == sujeto(16))
    cambiar(api, nuevo)
    modificada = next(m for m in api('02', MIEMBROS, 200)[0] if m['sujeto'] == sujeto(16))
    assert modificada['rol'] == 'ResponsableArea' and modificada['dependenciaId'] == AREA_1
    assert modificada['dependenciaLaboralId'] == AREA_2
    cambiar(api, solicitud(16, 'deshabilitar'))
    limitado = solicitud(4, 'modificar', rol='AnalistaPlanificacion', permisoPei=False, permisoPoa=True,
                         soloLectura=True, responsabilidad='Consultar POA')
    identificador = api('02', RUTA, 201, 'POST', limitado)[0]['id']
    api('04', '/peis', 200)
    decidir(api, identificador)
    api('04', '/peis', 403)
    api('04', '/poas', 200)
    api('04', '/poas', 403, 'POST', {'anio': 2468})
    perfil = api('04', '/sesion', 200)[0]['instituciones'][0]
    assert perfil['responsabilidad'] == limitado['responsabilidad'] and perfil['soloLectura']
    assert perfil['modulos'] == {'pei': False, 'poa': True}
    cambiar(api, dict(limitado, permisoPei=True, soloLectura=False, responsabilidad='Formular PEI y POA'))
    api('04', '/peis', 200)


def bajas(api):
    for operacion, aprobar, antes, despues in [
        ('deshabilitar', False, 200, 200), ('deshabilitar', True, 200, 403), ('reactivar', True, 403, 200)
    ]:
        cambio = solicitud(4, operacion)
        api('04', RUTA, 403, 'POST', cambio)
        identificador = api('02', RUTA, 201, 'POST', cambio)[0]['id']
        api('02', RUTA, 409, 'POST', cambio)
        api('04', '/poas', antes)
        decidir(api, identificador, aprobar)
        api('04', '/poas', despues)
        historial = api('01', RUTA, 200)[0]
        item = next(s for s in historial if s['id'] == identificador)
        assert item['estado'] == ('aprobada' if aprobar else 'rechazada')
        assert item['decisionSujeto'] == sujeto(1) and item['decididaEn']
    cambiar(api, solicitud(14, 'deshabilitar'))
    api('14', '/sesion', 403)
    api('14', '/sesion', 200, institution=B)
    cambiar(api, solicitud(14, 'reactivar'))


def autoria(api):
    poa, _ = api('05', '/poas', 201, 'POST', {'anio': 2468, 'dependenciaId': AREA_1})
    ruta = '/poas/' + poa['id']
    programacion = ruta + '/programacion'
    datos, h = api('05', programacion, 200)
    producto, h = api('05', ruta + '/productos', 201, 'POST', {'nombre': 'Verificar autoría'}, h['ETag'])
    ficha = ruta + '/productos/' + producto['id']
    actividad = dict(productoId=producto['id'], nombre='Preparar informe', meta='1', unidad='unidad',
                     inicio='2468-01-01', fin='2468-12-31', meses=['1'] + [None] * 11,
                     responsable=datos['responsables'][0])
    api('05', ruta + '/actividades/' + str(uuid4()), 200, 'PUT', actividad, h['ETag'])
    etag = completar_ficha(api, ruta, producto['id'])
    for accion, actor in [('remitir', '05'), ('elevar', '06'), ('aprobar_tecnico', '03')]:
        _, h = api(actor, ficha + '/transiciones', 200, 'POST', {'accion': accion}, etag)
        etag = h['ETag']
    inicial = api('07', programacion, 200)[0]
    historial = api('07', ficha + '/historial', 200)[0]
    assert inicial['productos'][0]['responsablePrincipal']['sujeto'] == sujeto(5)
    assert inicial['actividades'][0]['responsable']['sujeto'] == sujeto(5)
    assert historial['planificacion']['versiones'][0]['autor']['sujeto'] == sujeto(3)
    eventos = [e for e in api('07', '/auditoria', 200)[0] if e['sujeto'] in (sujeto(3), sujeto(5), sujeto(6))]
    assert {e['sujeto'] for e in eventos} == {sujeto(3), sujeto(5), sujeto(6)}
    for n in (5, 6, 3):
        cambiar(api, solicitud(n, 'deshabilitar'))
        api(f'{n:02}', '/sesion', 403)
        api(f'{n:02}', programacion, 403)
        api(f'{n:02}', ruta + '/productos', 403, 'POST', {'nombre': 'No autorizado'}, etag)
        tras_baja = api('07', programacion, 200)[0]
        for campo in ('productos', 'actividades'):
            assert tras_baja[campo] == inicial[campo]
        assert api('07', ficha + '/historial', 200)[0] == historial
        bitacora = api('07', '/auditoria', 200)[0]
        assert all(e in bitacora for e in eventos)
        cambiar(api, solicitud(n, 'reactivar'))
        api(f'{n:02}', programacion, 200)
    assert api('05', programacion, 200)[0]['responsables'] == datos['responsables']


def comprobar(api):
    original = directorio(api)
    paginacion(api)
    perfiles(api)
    bajas(api)
    autoria(api)
    assert directorio(api) == original
    print('RF-005/006/007/051: directorio, perfiles, baja, autoría y pendiente tras 200 resoluciones comprobados.')


if __name__ == '__main__':
    comprobar(requests('http://127.0.0.1:5080/api/v1', json.loads(Path(sys.argv[1]).read_text())))
