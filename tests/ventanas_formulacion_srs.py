"""RF-002/009: ventanas, autorización de alta y separación por institución/tipo."""


def comprobar(api):
    year = 2500  # Fuera de los intervalos de fixtures-f0.sql; la autorización se tramita por HTTP.
    original_peis = api('04', '/peis', 200)[0]
    original_poas = api('04', '/poas', 200)[0]
    poa = {'anio': year}
    pei = {'nombre': 'PEI ventana de prueba', 'tipo': 'ordinario',
           'fechaInicio': f'{year}-01-01', 'fechaFin': f'{year + 3}-12-31',
           'mision': 'Atender a la comunidad.', 'vision': 'Servicios accesibles.', 'valores': 'Transparencia.'}

    api('04', '/peis', 409, 'POST', pei)
    api('04', f"/peis/{'00000000-0000-4000-8000-000000002500'}/excel", 409, 'POST', {})
    api('04', '/poas', 409, 'POST', poa)
    api('02', '/poas', 403, 'POST', poa)

    api('05', '/ventanas-formulacion', 403, 'POST', {'tipo': 'poa', 'anioInicio': year, 'anioFin': year})
    api('04', '/ventanas-formulacion', 201, 'POST', {'tipo': 'poa', 'anioInicio': year, 'anioFin': year})
    propuesta = next(w for w in api('04', '/ventanas-formulacion', 200)[0]
                    if w['tipo'] == 'poa' and w['anioInicio'] == year and w['estado'] == 'propuesta')
    api('04', f"/ventanas-formulacion/{propuesta['id']}/comentario", 403, 'PATCH', {'comentario': 'Consulta.'})
    api('02', f"/ventanas-formulacion/{propuesta['id']}/comentario", 200, 'PATCH', {'comentario': 'Conforme con el calendario institucional.'})
    api('04', f"/ventanas-formulacion/{propuesta['id']}/autorizar", 403, 'POST', {})
    api('03', f"/ventanas-formulacion/{propuesta['id']}/autorizar", 200, 'POST', {})

    api('04', '/ventanas-formulacion', 201, 'POST', {'tipo': 'pei', 'anioInicio': year, 'anioFin': year + 3})
    propuesta_pei = next(w for w in api('04', '/ventanas-formulacion', 200)[0]
                        if w['tipo'] == 'pei' and w['anioInicio'] == year and w['estado'] == 'propuesta')
    api('03', f"/ventanas-formulacion/{propuesta_pei['id']}/autorizar", 200, 'POST', {})
    created_pei, headers = api('04', '/peis', 201, 'POST', pei)
    api('04', '/pei-versiones/' + created_pei['versionId'], 409, 'PATCH',
        dict(pei, fechaInicio='2501-01-01', fechaFin='2504-12-31'), headers['ETag'])
    api('14', '/peis', 409, 'POST', dict(pei, nombre='Mismo proceso con otro nombre'))
    assert [p['id'] for p in api('04', '/peis', 200)[0] if p['fechaInicio'] == pei['fechaInicio']] == [created_pei['id']]
    created_poa, _ = api('05', '/poas', 201, 'POST', poa)
    assert created_pei['fechaInicio'] == pei['fechaInicio'] and created_poa['anio'] == year

    # La solicitud solapada queda en propuesta y la segunda autorización devuelve 409.
    api('04', '/ventanas-formulacion', 201, 'POST', {'tipo': 'poa', 'anioInicio': year, 'anioFin': year})
    segunda = next(w for w in api('04', '/ventanas-formulacion', 200)[0]
                   if w['tipo'] == 'poa' and w['anioInicio'] == year and w['estado'] == 'propuesta')
    api('03', f"/ventanas-formulacion/{segunda['id']}/autorizar", 409, 'POST', {})
    assert {p['id'] for p in api('04', '/peis', 200)[0]} >= {p['id'] for p in original_peis}
    assert {p['id'] for p in api('04', '/poas', 200)[0]} >= {p['id'] for p in original_poas}
    print('RF002/009: roles, comentario, autorización, 403/409, alta fuera de fixture y conservación de borradores comprobados.')
