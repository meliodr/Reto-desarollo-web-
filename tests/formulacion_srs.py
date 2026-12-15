"""Completar explícitamente las fichas de los escenarios históricos mediante la API.

Los datos de ensayo no describen ni modifican matrices originales. La validación
negativa de fichas incompletas se prueba en f2_f3_avance y poa_excel_confirmacion.
"""


def completar_ficha(api, path, producto_id, actor='05'):
    data, headers = api(actor, path + '/programacion', 200)
    tag = headers['ETag']
    producto = next(p for p in data['productos'] if p['id'] == producto_id)
    actividades = [a for a in data['actividades'] if a['productoId'] == producto_id]
    assert actividades, 'El escenario debe programar actividades antes de completar la ficha'
    if not producto.get('descripcion') or not producto.get('responsablePrincipal'):
        _, h = api(actor, path + '/productos/' + producto_id, 200, 'PUT', {
            'nombre': producto['nombre'], 'descripcion': producto.get('descripcion') or 'Descripción explícita del producto de ensayo',
            'responsablePrincipal': producto.get('responsablePrincipal') or actividades[0]['responsable'],
        }, tag)
        tag = h['ETag']
    for actividad in actividades:
        if not actividad.get('medioVerificacion'):
            _, h = api(actor, path + '/actividades/' + actividad['id'], 200, 'PUT',
                       dict(actividad, medioVerificacion='Acta de resultados del ensayo'), tag)
            tag = h['ETag']
    return tag
