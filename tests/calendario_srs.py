"""RF-008/042: calendario propuesto, aprobado, aislado y recuperable por HTTP."""
def comprobar(api, otra_institucion):
    ruta = '/calendario'
    propuesta = dict(periodo='2026-01-01', zona='America/Santo_Domingo', feriados=['2026-03-16'],
                     limiteEntrega='2026-03-21T16:00:00-04:00', inicioSolicitudes='2026-03-05T09:00:00-04:00',
                     limiteSolicitudes='2026-03-24T15:00:00-04:00')
    api('07', ruta, 403, 'POST', propuesta)
    for cambio in [dict(zona='No/Existe'), dict(feriados=['2025-12-31']), dict(periodo='2026-02-01'),
                   dict(limiteEntrega='2026-03-01T23:59:59-04:00'),
                   dict(limiteEntrega='2026-03-21T16:00:00'), dict(limiteSolicitudes='2026-03-24T15:00:00'),
                   dict(inicioSolicitudes='2026-03-05T09:00:00')]:  # Nunca interpretar la hora del servidor como la institucional.
        api('02', ruta, 422, 'POST', propuesta | cambio)
    alta, _ = api('02', ruta, 201, 'POST', propuesta)
    assert (alta['apertura'], alta['inicioCierre']) == ('2026-03-02', '2026-03-22')
    accion = f"{ruta}/{alta['id']}/aprobacion"
    api('02', accion, 403, 'POST', {})
    def leer():
        return next(c for c in api('04', ruta, 200)[0] if c['id'] == alta['id'])
    assert not leer()['aprobado']
    api('01', accion, 200, 'POST', {})
    assert leer()['aprobado'] and leer()['feriados'] == propuesta['feriados']
    api('01', accion, 409, 'POST', {})
    assert all(c['id'] != alta['id'] for c in api('10', ruta, 200, institution=otra_institucion)[0])
    eventos = api('04', '/calendario/eventos?desde=2026-03-01&hasta=2026-03-31', 200)[0]
    assert next(e for e in eventos if e['id'] == 'eva-' + alta['id'])['inicio'] == '2026-03-02'
    fase = next(e for e in eventos if e['id'] == 'fas-' + alta['id'])
    assert (fase['inicio'], fase['fin']) == ('2026-03-22', '2026-03-31')
    assert any(e['id'].startswith('fer-' + alta['id'] + '-') and e['inicio'] == '2026-03-16' for e in eventos)
    print('RF-042: calendario trimestral verificado.')

    def propuesta_anual(anio, zona='America/Santo_Domingo'):
        return {'trimestres': [dict(periodo=f'{anio}-{mes:02d}-01', zona=zona, feriados=[], limiteEntrega=f'{anio}-{mes+2:02d}-21T16:00:00-04:00', inicioSolicitudes=f'{anio}-{mes+2:02d}-05T09:00:00-04:00', limiteSolicitudes=f'{anio}-{mes+2:02d}-24T15:00:00-04:00') for mes in (1, 4, 7, 10)]}
    anio = next(y for y in range(2200, 9999) if all(c['periodo'][:4] != str(y) for c in api('04', ruta, 200)[0]))
    anual = propuesta_anual(anio)
    api('02', '/calendario/anual', 422, 'POST', anual | {'trimestres': anual['trimestres'][:3]})
    invalida = propuesta_anual(anio)
    invalida['trimestres'][2]['zona'] = 'No/Existe'
    api('02', '/calendario/anual', 422, 'POST', invalida)
    assert all(c['periodo'][:4] != str(anio) for c in api('04', ruta, 200)[0])
    creada, _ = api('02', '/calendario/anual', 201, 'POST', anual)
    assert creada == {'anio': anio, 'cantidad': 4}
    cuartos = [c for c in api('04', ruta, 200)[0] if c['periodo'][:4] == str(anio)]
    assert len(cuartos) == 4 and all(not c['aprobado'] for c in cuartos)
    for c in cuartos:
        api('02', f"{ruta}/{c['id']}/aprobacion", 403, 'POST', {})
        api('01', f"{ruta}/{c['id']}/aprobacion", 200, 'POST', {})
    assert all(c['aprobado'] for c in [x for x in api('04', ruta, 200)[0] if x['periodo'][:4] == str(anio)])
    print('Calendario anual: atomicidad, propuestas pendientes y aprobación superadmin verificadas.')
