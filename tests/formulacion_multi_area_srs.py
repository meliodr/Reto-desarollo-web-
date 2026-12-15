"""RF-002: dos responsables formulan con acceso separado en un POA anual."""
from uuid import uuid4

from f0_smoke import AREA_1, AREA_2, B


def comprobar(api):
    anio = 2624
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
                         meses=['1'] + [None] * 11, responsable=datos['responsables'][0], inicio='2624-01-01', fin='2624-12-31')
        aid = str(uuid4())
        api(actor, ruta + '/actividades/' + aid, 200, 'PUT', actividad, nueva['ETag'])
        return producto, aid, actividad

    primero, aid1, actividad1 = crear('05', AREA_1)
    segundo, aid2, actividad2 = crear('12', AREA_2)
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
    api('03', ruta + '/transiciones', 409, 'POST', {'accion': 'enviar'}, h1['ETag'])
    institucional, cabecera = api('04', ruta + '/programacion', 200)
    assert cabecera['ETag'] == h1['ETag']
    assert {p['dependenciaId'] for p in institucional['productos']} == {AREA_1, AREA_2}
    assert {a['id']: a['nombre'] for a in institucional['actividades']} == {aid1: actividad1['nombre'], aid2: actividad2['nombre']}
    print('RF-002 multiárea: dos responsables formularon productos y actividades separados en el mismo POA anual; '
          'las consultas y escrituras de otra área se denegaron.')
