"""RF-038: aportar y recuperar un archivo real sin conceder acceso a otra área."""
import base64


def contenido_prueba(matriz=None):
    # Sin libro privado, probar la conservación de bytes y el límite de tamaño;
    # este contenido sintético no representa un libro Excel válido.
    return matriz.read_bytes() if matriz else b'A' * (5 * 1024 * 1024)


def comprobar_archivo(api, plan, actividad, matriz):
    ruta=plan+'/ejecucion'
    entrega=dict(actividadId=actividad,periodo='2313-03-01',valor=1,resultado='Un caso atendido')
    api('05',ruta+'/avances',422,'POST',entrega)
    avance=api('05',ruta+'/avances',201,'POST',dict(entrega,desviacion='Faltó un insumo',consecuencia='Quedó una solicitud en espera',accionCorrectiva='Entregar el insumo pendiente'))[0]['id']
    datos=contenido_prueba(matriz)
    if not matriz:
        # Ensayar también el tamaño máximo que anuncia la interfaz.
        excesivo=base64.b64encode(datos+b'A').decode('ascii')
        api('05',ruta+'/evidencias',422,'POST',dict(ejecucionId=avance,tipo='excel',referencia='Excesivo',archivo=excesivo))
    soporte=dict(ejecucionId=avance,tipo='excel' if matriz else 'acta',referencia='Matriz de ensayo' if matriz else 'Adjunto sintético de ensayo',archivo=base64.b64encode(datos).decode('ascii'))
    api('05',ruta+'/evidencias',422,'POST',dict(soporte,tipo='url'))
    api('05',ruta+'/evidencias',422,'POST',dict(soporte,archivo=''))
    evidencia=api('05',ruta+'/evidencias',201,'POST',soporte)[0]['id']
    visibles=api('07',ruta,200)[0]['avances']; fila=next(a for a in visibles if a['id']==avance);adjuntos=fila['evidencias']
    assert (fila['valor'],fila['desviacion'],fila['consecuencia'],fila['accionCorrectiva'])==(1,'Faltó un insumo','Quedó una solicitud en espera','Entregar el insumo pendiente')
    decision=api('05',plan+'/reprogramaciones',200)[0][0]['decisiones'][-1]
    assert (fila['poaVersionId'],fila['productoVersionId'])==(decision['versionPoa'],decision['versionProducto'])
    assert [(e['id'],e['tieneArchivo']) for e in adjuntos]==[(evidencia,True)]
    url=ruta+'/evidencias/'+evidencia+'/archivo'
    archivo,cabeceras=api('07',url,200);assert archivo==datos and 'no-store' in cabeceras['Cache-Control']
    api('12',url,404)
    print('RF038: el Auditor recuperó el adjunto byte por byte; acceso ajeno y adjuntos inválidos rechazados.')
