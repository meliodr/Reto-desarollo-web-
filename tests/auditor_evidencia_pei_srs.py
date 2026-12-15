"""RF-003: evidencia PEI visible al Auditor sin facultad de escritura."""
from f0_smoke import B


def comprobar(api, seguimiento, medicion_id, indicador_id):
    antes, _ = api('07', seguimiento, 200)
    evidencia = next(m for m in antes if m['id'] == medicion_id)
    assert evidencia['evidenciaUrl'] == 'https://example.org/acta'
    assert evidencia['indicadorId'] == indicador_id
    assert evidencia['estado'] == 'observada'
    assert evidencia['motivoRevision'] == 'Actualiza la evidencia.'
    api('10', seguimiento, 404, institution=B)
    api('07', seguimiento + '/mediciones', 403, 'POST', {
        'indicadorId': indicador_id, 'periodo': '2320-03-01', 'valor': 80,
        'unidad': 'unidad', 'evidenciaUrl': 'https://example.org/otra-acta',
    })
    api('07', seguimiento + '/mediciones/' + medicion_id + '/revision', 403, 'POST',
        {'estado': 'validada', 'motivo': 'Intento del Auditor'})
    # No existe edición directa de una medición: se comprueba también que no
    # se pueda modificar o eliminar la referencia mediante verbos alternativos.
    for metodo in ('PUT', 'PATCH', 'DELETE'):
        api('07', seguimiento + '/mediciones/' + medicion_id + '/revision', 405, metodo,
            {'evidenciaUrl': 'https://example.org/sustituta'})
    despues, _ = api('07', seguimiento, 200)
    assert despues == antes, 'Una operación del Auditor alteró las mediciones o evidencias'
    print('RF-003 PEI PASS: Auditor consulta referencia y observación; registro/revisión '
          'denegados, verbos de edición no disponibles, snapshot intacto y otra institución excluida.')
