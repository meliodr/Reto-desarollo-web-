from uuid import uuid4
from f0_smoke import AREA_1


def comprobar_continuidad(api, path, producto, omitido, base):
    from saldo_continuidad_srs import comprobar_saldo_continuidad
    comprobar_saldo_continuidad(api, path, producto)
    ruta=path+'/continuidades'
    datos=dict(productoId=producto, periodo='2002-01-01', ejecucion='Parcial', completadas='Dos casos declarados en revisión', pendientes='Casos sin atender', metas='0.45 unidades', evidencias='Actas primera y segunda', motivo='Extender atención', respaldo='Resolución de prueba')
    api('06',ruta,403,'POST',datos)
    api('05',ruta,422,'POST',dict(datos,metas=' '))
    api('05',ruta,409,'POST',dict(datos,productoId=omitido))
    api('05',ruta,409,'POST',dict(datos,periodo='2002-04-01'))
    from ventanas import fuera_de_ventana
    fuera_de_ventana(api, ruta, datos, '2002-01-01')
    sol,_=api('05',ruta,201,'POST',datos)
    api('05',ruta,409,'POST',datos)
    decision=ruta+'/'+sol['id']+'/decision'
    def avisos(actor):
        return [(t['accion'], t['ruta']) for t in api(actor, '/bandeja', 200)[0] if t['id'] == sol['id']]

    assert avisos('03') == avisos('04') == [('Decidir continuidad', path + '/continuidad')]
    assert avisos('05') == avisos('06') == avisos('12') == []
    autorizar=dict(accion='autorizar',motivo='Conforme al respaldo')
    api('08',decision,403,'POST',autorizar)
    api('03',decision,200,'POST',autorizar)
    api('05',decision,409,'POST',dict(accion='retirar',motivo='Tardío'))
    assert avisos('03') == []
    assert avisos('05') == [('Consultar continuidad autorizada', path + '/continuidad')]
    destino,_=api('04','/poas',201,'POST',dict(anio=2003,dependenciaId=AREA_1))
    siguiente='/poas/'+destino['id']
    assert avisos('05') == [('Vincular continuidad', siguiente + '/continuidad')]
    assert avisos('12') == []
    autorizadas,_=api('05',siguiente+'/continuidades',200)
    assert autorizadas[0]['id']==sol['id'] and autorizadas[0]['estado']=='autorizada'
    detalle,h=api('05',siguiente+'/programacion',200); assert not detalle['productos']
    prod,h=api('05',siguiente+'/productos',201,'POST',dict(nombre='Continuación de atención'),h['ETag'])
    vincular=dict(accion='vincular',motivo='Programación explícita',productoDestino=prod['id'])
    api('05',decision,409,'POST',vincular)
    nueva=dict(base,productoId=prod['id'],inicio='2003-01-01',fin='2003-12-31',meta='0.45',meses=['0.45']+[None]*11)
    api('05',siguiente+'/actividades/'+str(uuid4()),200,'PUT',nueva,h['ETag'])
    api('05',decision,200,'POST',vincular)
    api('05',decision,409,'POST',vincular)
    assert avisos('05') == [('Consultar continuidad vinculada', path + '/continuidad')]
    historial=api('05',ruta,200)[0][0]
    assert historial['producto_destino']==prod['id'] and len(historial['decisiones'])==2
    assert api('05',siguiente+'/programacion',200)[0]['productos'][0]['estado']=='borrador'
    from auditoria_versiones_srs import ultimo_cambio
    traza = ultimo_cambio(api, 'poa_continuidad', sol['id'])
    assert traza['poa_destino']['nuevo'] == destino['id']
    assert traza['producto_destino']['nuevo'] == prod['id']
    print('RF054: origen oficial, ventana, autorización de Planificación, meta explícita y borrador sucesor sin aprobar.')
