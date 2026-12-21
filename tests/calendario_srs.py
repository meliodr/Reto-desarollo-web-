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
    print('RF-042: apertura con feriado, fases y cierre natural, aprobación separada y aislamiento verificados.')