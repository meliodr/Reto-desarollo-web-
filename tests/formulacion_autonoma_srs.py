"""Auditoría RF-002: captura autónoma por ambos roles y observación del límite multiárea."""
from uuid import uuid4
from f0_smoke import AREA_1, AREA_2, B


def comprobar(api):
    api('04', '/peis', 403)
    comprobar_area_del_producto(api)
    for actor, anio in (('04', 2620), ('05', 2621)):
        plan, _ = api(actor, '/poas', 201, 'POST', {'anio': anio, 'dependenciaId': AREA_1})
        assert plan['peiId'] is None and plan['peiVersionId'] is None
        assert plan['dependenciaId'] == AREA_1 and plan['estado'] == 'borrador'
        assert (plan['fechaInicio'], plan['fechaFin']) == (f'{anio}-01-01', f'{anio}-12-31')
        ruta = '/poas/' + plan['id']
        datos, h = api(actor, ruta + '/programacion', 200)
        producto, h = api(actor, ruta + '/productos', 201, 'POST', {'nombre': f'Producto autónomo {actor}'}, h['ETag'])
        actividad = dict(productoId=producto['id'], nombre='Atender solicitudes', meta='3',
                         unidad='unidad', regla='acumulativa', meses=['1', '2'] + [None] * 10,
                         responsable=datos['responsables'][0], inicio=f'{anio}-01-01', fin=f'{anio}-12-31')
        aid = str(uuid4())
        api(actor, ruta + '/actividades/' + aid, 200, 'PUT', actividad, h['ETag'])
        relectura, _ = api(actor, ruta + '/programacion', 200)
        assert relectura['plan']['estado'] == 'borrador'
        assert relectura['productos'][0]['id'] == producto['id']
        assert producto['dependenciaId'] == relectura['productos'][0]['dependenciaId'] == AREA_1
        registrada = next(a for a in relectura['actividades'] if a['id'] == aid)
        assert registrada['productoId'] == producto['id'] and registrada['meses'] == actividad['meses']
        assert registrada['responsable'] == actividad['responsable']
        api('12', ruta + '/programacion', 404)
        api('10', ruta + '/programacion', 404, institution=B)
        # Sonda de la brecha documentada: 409 es el comportamiento observado,
        # NO un criterio de aceptación satisfecho del expediente multiárea.
        api('12', '/poas', 409, 'POST', {'anio': anio, 'dependenciaId': AREA_2})
    api('05', '/poas', 403, 'POST', {'anio': 2622, 'dependenciaId': AREA_2})
    print('RF-002 PASS parcial: Analista y Responsable registraron productos y actividades '
          'sin PEI, con año, responsable y aislamiento releídos por HTTP.')
    print('RF-002/009/018/026 BRECHA CONFIRMADA: otra área no accede al expediente y '
          'su alta del mismo año recibe 409. No se acredita trabajo multiárea.')


def comprobar_area_del_producto(api):
    plan, _ = api('04', '/poas', 201, 'POST', {'anio': 2623})
    ruta = '/poas/' + plan['id']
    _, cabecera = api('04', ruta + '/programacion', 200)
    producto, creada = api('04', ruta + '/productos', 201, 'POST',
                            {'nombre': 'Ficha anterior a la asignación'}, cabecera['ETag'])
    assert producto['dependenciaId'] is None
    api('12', ruta + '/programacion', 404)
    _, asignada = api('04', ruta + '/dependencia', 200, 'PUT', {'dependenciaId': AREA_2}, creada['ETag'])
    datos, actual = api('12', ruta + '/programacion', 200)
    assert actual['ETag'] == asignada['ETag']
    assert [p['dependenciaId'] for p in datos['productos']] == [AREA_2]
    api('05', ruta + '/programacion', 404)
    ficha = {'nombre': producto['nombre'], 'descripcion': 'Ficha de Tecnología',
             'responsablePrincipal': datos['responsables'][0]}
    editada, cabecera = api('12', ruta + '/productos/' + producto['id'], 200, 'PUT', ficha, actual['ETag'])
    assert editada['dependenciaId'] == AREA_2 and editada['responsablePrincipal'] == ficha['responsablePrincipal']
    actividad = dict(productoId=producto['id'], nombre='Validar el ámbito del responsable', meta='1',
                     unidad='unidad', meses=['1'] + [None] * 11, responsable=ficha['responsablePrincipal'],
                     inicio='2623-01-01', fin='2623-12-31')
    otra_cuenta = dict(actividad['responsable'], sujeto='30000000-0000-4000-8000-000000000005')
    ruta_actividad = ruta + '/actividades/' + str(uuid4())
    api('04', ruta_actividad, 422, 'PUT', dict(actividad, responsable=otra_cuenta), cabecera['ETag'])
    _, programada = api('12', ruta_actividad, 200, 'PUT', actividad, cabecera['ETag'])
    api('04', ruta + '/dependencia', 409, 'PUT', {'dependenciaId': AREA_1}, programada['ETag'])
    assert api('12', ruta + '/programacion', 200)[0]['productos'][0]['dependenciaId'] == AREA_2
    print('POA área del producto: conserva la ficha al asignar el área, valida el responsable y protege el ámbito.')
