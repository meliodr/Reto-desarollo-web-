"""RF-029: retirada propia del PEI antes de resolución, sin borrar su estructura."""
from f0_smoke import B


def comprobar(api):
    pei = api('04', '/peis', 201, 'POST', dict(
        nombre='PEI con retirada verificable', tipo='ordinario', fechaInicio='2380-01-01',
        fechaFin='2383-12-31', mision='Servir.', vision='Mejorar.', valores='Transparencia.'))[0]
    raiz = '/peis/' + pei['id']
    vid = pei['versionId']
    api('04', raiz + '/catalogo-digemaps', 201, 'POST', {})

    def ruta():
        return '/pei-versiones/' + vid

    def actual():
        return api('04', ruta(), 200)

    def paso(accion, actor='04', esperado=200, tag=None, **campos):
        return api(actor, ruta() + '/transiciones', esperado, 'POST', dict(accion=accion, **campos),
                   tag or actual()[1]['ETag'])

    def acciones(actor='04'):
        return api(actor, ruta() + '/transiciones', 200)[0]['acciones']

    mapa = api('07', raiz + '/mapa?versionId=' + vid, 200)[0]
    paso('enviar')
    assert acciones() == ['retirar'] and acciones('14') == []
    antes = actual()[0]
    paso('retirar', '14', 403)
    paso('retirar', '07', 403)
    api('10', ruta(), 404, institution=B)
    assert actual()[0] == antes
    obsoleto = actual()[1]['ETag']
    paso('revisar', '03')
    api('04', ruta() + '/transiciones', 428, 'POST', dict(accion='retirar'))
    paso('retirar', esperado=412, tag=obsoleto)
    paso('retirar')
    assert actual()[0]['estado'] == 'borrador'
    assert api('07', raiz + '/mapa?versionId=' + vid, 200)[0] == mapa
    paso('retirar', esperado=409)

    paso('enviar', '14')
    assert acciones() == [] and acciones('14') == ['retirar']
    paso('retirar', esperado=403)
    paso('retirar', '14')
    for estado in ('observado', 'corregido'):
        paso('enviar')
        paso('devolver', '03', motivo='Aclarar los resultados')
        if estado == 'corregido':
            paso('corregir')
        assert 'retirar' in acciones()
        paso('retirar')
        assert actual()[0]['estado'] == 'borrador'
    historia = api('07', ruta() + '/historial', 200)[0]
    retiros = [h for h in historia if h['accion'] == 'retirar']
    assert [h['sujeto'][-2:] for h in retiros] == ['04', '14', '04', '04']
    assert all(h['registradaEn'] and h['emisor'] and h['estadoNuevo'] == 'borrador' for h in retiros)
    assert all(h['motivo'] == 'Solicitud retirada por quien la presentó.' for h in retiros)
    assert api('07', raiz + '/mapa?versionId=' + vid, 200)[0] == mapa
    assert all(p['id'] != pei['id'] for p in api('07', '/peis?oficiales=true', 200)[0])

    for accion, actor in (('enviar','04'), ('revisar','03'), ('aprobar','08')):
        paso(accion, actor)
    aprobada = actual()[0]
    paso('retirar', esperado=409)
    assert actual()[0] == aprobada
    paso('publicar', '03')
    oficial = actual()[0]
    paso('retirar', esperado=409)
    assert actual()[0] == oficial
    publicada = vid
    nueva = api('04', raiz + '/versiones', 201, 'POST', dict(
        motivo='Revisar la visión', ventana='2380-01-01', elementos='Visión institucional',
        evidencia=dict(tipo='acta', referencia='Acta de ensayo')), actual()[1]['ETag'])[0]
    vid = nueva['versionId']
    borrador, h = actual()
    api('04', ruta(), 200, 'PATCH', dict(borrador, vision='Visión propuesta pendiente'), h['ETag'])
    paso('enviar')
    paso('retirar')  # No depende de una ventana abierta: no eleva ni publica.
    assert actual()[0]['estado'] == 'borrador'
    assert api('07', '/pei-versiones/' + publicada, 200)[0] == oficial
    assert next(p for p in api('07', '/peis?oficiales=true', 200)[0] if p['id'] == pei['id'])['versionId'] == publicada
    print('RF029 PEI PASS: solicitante vigente, ETag, historial, estructura conservada, '
          'retirada antes de aprobar y publicación anterior intacta.')
