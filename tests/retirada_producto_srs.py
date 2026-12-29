"""RF-029: retirar la aprobación inicial por su solicitante, sin efectos oficiales."""
from uuid import uuid4

from f0_smoke import AREA_1, B
from formulacion_srs import completar_ficha


def comprobar(api):
    plan = api('05', '/poas', 201, 'POST', dict(anio=2008, dependenciaId=AREA_1))[0]
    ruta = '/poas/' + plan['id']
    programacion = ruta + '/programacion'

    def datos(actor='05'):
        return api(actor, programacion, 200)

    def producto(pid, actor='05'):
        return next(p for p in datos(actor)[0]['productos'] if p['id'] == pid)

    def paso(pid, accion, actor='05', esperado=200, tag=None, **campos):
        return api(actor, ruta + '/productos/' + pid + '/transiciones', esperado, 'POST',
                   dict(accion=accion, **campos), tag or datos(actor)[1]['ETag'])

    ids = []
    for nombre in ('Producto con solicitud retirable', 'Producto independiente'):
        detalle, h = datos()
        p, h = api('05', ruta + '/productos', 201, 'POST', dict(nombre=nombre), h['ETag'])
        ids.append(p['id'])
        api('05', ruta + '/actividades/' + str(uuid4()), 200, 'PUT', dict(
            productoId=p['id'], nombre='Atender casos', meta='1', unidad='unidad',
            meses=['1'] + [None]*11, responsable=detalle['responsables'][0],
            inicio='2008-01-01', fin='2008-12-31'), h['ETag'])
        completar_ficha(api, ruta, p['id'])
    a, b = ids
    paso(a, 'remitir')
    assert producto(a)['puedeRetirar'] and not producto(a, '04')['puedeRetirar']
    antes = datos()[0]
    paso(a, 'retirar', '04', 403)
    api('12', ruta + '/productos/' + a + '/transiciones', 404, 'POST',
        dict(accion='retirar'), datos()[1]['ETag'])
    api('10', programacion, 404, institution=B)
    assert datos()[0] == antes
    obsoleto = datos()[1]['ETag']
    for accion, actor in (('remitir','05'), ('elevar','06'), ('aprobar_tecnico','03')):
        paso(b, accion, actor)
    independiente = producto(b)
    api('05', ruta + '/productos/' + a + '/transiciones', 428, 'POST', dict(accion='retirar'))
    paso(a, 'retirar', esperado=412, tag=obsoleto)
    paso(a, 'retirar')
    assert (producto(a)['estado'], producto(a)['versionId'], producto(a)['puedeRetirar']) == ('borrador', None, False)
    assert producto(b) == independiente
    paso(a, 'retirar', esperado=403)

    # También se retira después de elevar, sin crear una versión técnica.
    paso(a, 'remitir')
    paso(a, 'elevar', '06')
    assert producto(a)['puedeRetirar']
    paso(a, 'retirar')
    assert producto(a)['versionId'] is None and producto(b) == independiente

    # Una nueva remisión cambia al solicitante aunque no cambie el responsable principal.
    paso(a, 'remitir')
    paso(a, 'observar', '06', motivo='Aclarar el alcance')
    assert producto(a)['puedeRetirar']
    paso(a, 'retirar')
    paso(a, 'remitir')
    paso(a, 'observar', '06', motivo='Verificar la nueva descripción')
    paso(a, 'remitir', '04')
    assert producto(a, '04')['puedeRetirar'] and not producto(a)['puedeRetirar']
    paso(a, 'retirar', esperado=403)
    paso(a, 'retirar', '04')
    assert producto(a)['estado'] == 'borrador' and producto(b) == independiente

    historia = api('07', ruta + '/productos/' + a + '/historial', 200)[0]['planificacion']['revisiones']
    retiros = [r for r in historia if r['estado'] == 'borrador']
    assert len(retiros) == 4
    assert all(r['motivo'] == 'Solicitud retirada por quien la presentó.' and r['fecha'] and r['autor']['emisor'] for r in retiros)
    assert [r['autor']['sujeto'][-2:] for r in retiros] == ['05', '05', '05', '04']
    assert any(r['motivo'] == 'Aclarar el alcance' for r in historia)

    for accion, actor in (('remitir','05'), ('elevar','06'), ('aprobar_tecnico','03')):
        paso(a, accion, actor)
    aprobada = datos()[0]
    assert not producto(a)['puedeRetirar']
    paso(a, 'retirar', esperado=403)
    assert datos()[0] == aprobada and producto(b) == independiente
    versiones = [producto(a)['versionId'], producto(b)['versionId']]
    api('05', ruta + '/transiciones', 200, 'POST', dict(accion='enviar', versiones=versiones), datos('05')[1]['ETag'])
    api('06', ruta + '/transiciones', 200, 'POST', dict(accion='aprobar_area'), datos('06')[1]['ETag'])
    composicion = datos()[0]['composiciones']
    assert len(composicion)==2 and all(c['puedeRetirar'] for c in composicion)
    api('05', ruta + '/transiciones', 200, 'POST', dict(accion='retirar', composicionId=composicion[0]['composicionId']), datos()[1]['ETag'])
    assert datos()[0]['composiciones']==[dict(c,estado='retirada',puedeRetirar=False) for c in composicion]
    api('05', ruta + '/transiciones', 200, 'POST', dict(accion='enviar', versiones=versiones), datos()[1]['ETag'])
    api('06', ruta + '/transiciones', 200, 'POST', dict(accion='aprobar_area'), datos('06')[1]['ETag'])
    for accion, actor in (('consolidar','03'), ('aprobar','08'), ('publicar','03')):
        api(actor, ruta + '/transiciones', 200, 'POST', dict(accion=accion), datos(actor)[1]['ETag'])
    publicada = datos()[0]
    paso(a, 'retirar', esperado=409)
    assert datos()[0] == publicada and not any(p['puedeRetirar'] for p in publicada['productos'])
    print('RF029 retirada inicial PASS: solicitante vigente, Área y revisión técnica, ETag, historial, '
          'producto independiente y denegación tras aprobación/publicación comprobados.')
