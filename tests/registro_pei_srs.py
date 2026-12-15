"""RF-001: registro y captura estratégica con POA deshabilitado, API real de F1."""
from f0_smoke import B


def comprobar(api):
    sesion, _ = api('04', '/sesion', 200)
    assert sesion['instituciones'][0]['modulos'] == {'pei': True, 'poa': False}
    api('04', '/poas', 403)
    iniciales = api('04', '/peis', 200)[0]
    base = dict(nombre='Auditoría RF-001', tipo='ordinario', fechaInicio='2400-01-01',
                fechaFin='2403-12-31', mision='Atender a la comunidad.',
                vision='Servicios accesibles.', valores='Transparencia.')
    for cambios in (
        dict(fechaFin='2402-12-31'), dict(fechaFin='2404-12-31'),
        dict(tipo='extraordinario', fechaFin='2403-12-31'),
        dict(tipo='extraordinario', fechaFin='2405-12-31'),
        dict(fechaFin='2399-12-31'),
    ):
        error, _ = api('04', '/peis', 422, 'POST', dict(base, **cambios))
        assert 'fechaFin' in error['errors']
    assert api('04', '/peis', 200)[0] == iniciales, 'Una vigencia inválida dejó un expediente'

    creados = []
    for tipo, inicio, fin in (('ordinario', '2400-01-01', '2403-12-31'),
                              ('extraordinario', '2410-01-01', '2414-12-31')):
        datos = dict(base, tipo=tipo, fechaInicio=inicio, fechaFin=fin)
        pei, headers = api('04', '/peis', 201, 'POST', datos)
        assert pei['estado'] == 'borrador' and headers['ETag']
        path = '/peis/' + pei['id']
        leido, _ = api('04', path, 200)
        assert all(leido[k] == v for k, v in datos.items())
        assert leido['versionId'] == pei['versionId']
        api('10', path, 404, institution=B)
        eje, _ = api('04', path + '/ejes', 201, 'POST', {'nombre': 'Servicios digitales'})
        objetivos = path + '/ejes/' + eje['id'] + '/objetivos'
        estrategia = dict(codigo='OE-01', nombre='Digitalizar la atención',
                          descripcion='Estrategia aportada por la institución.',
                          resultadoEsperado='Trámites disponibles en línea.',
                          lineaAccion='Publicar el catálogo de servicios.')
        objetivo, _ = api('04', objetivos, 201, 'POST', estrategia)
        recuperado, _ = api('04', objetivos + '/' + objetivo['id'], 200)
        assert all(recuperado[k] == v for k, v in estrategia.items())
        detalle_objetivo = objetivos + '/' + objetivo['id']
        ficha = dict(nombre='Trámites habilitados', formula='Contar trámites', unidad='Trámite',
                     meta='20', frecuencia='Mensual', sentido='ascendente', metodoCalculo='valor_directo')
        indicador, _ = api('04', detalle_objetivo + '/indicadores', 201, 'POST', ficha)
        assert any(i['id'] == indicador['id'] and i['nombre'] == ficha['nombre']
                   for i in api('04', detalle_objetivo + '/indicadores', 200)[0])
        riesgo = dict(nombre='Interrupción de servicio', descripcion='Canal fuera de servicio.', probabilidad=3, impacto=5)
        guardado, _ = api('04', detalle_objetivo + '/riesgos', 201, 'POST', riesgo)
        assert any(r['id'] == guardado['id'] and r['nombre'] == riesgo['nombre']
                   for r in api('04', detalle_objetivo + '/riesgos', 200)[0])
        assert api('04', path, 200)[0]['estado'] == 'borrador'
        creados.append(pei['id'])
    assert set(creados) <= {p['id'] for p in api('04', '/peis', 200)[0]}
    api('04', '/poas', 403)
    print('RF-001: cuatro/cinco años, vigencias inválidas sin altas, estrategia releída, '
          'borradores institucionales y registro con POA deshabilitado verificados por HTTP.')
