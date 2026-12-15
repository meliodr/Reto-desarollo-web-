"""RF-046/047/058: informe HTTP sin SQL, sobre el POA ya publicado de F2."""
from uuid import uuid4

from f0_smoke import AREA_1


def comprobar(api, anio, producto_id, actividad_id, responsable):
    ruta = f'/poas/informe?anio={anio}'

    def filas(data):
        return [r for a in data['areas'] for g in a['grupos'] for r in g['resultados']]

    primero, _ = api('07', ruta + '&trimestre=1', 200)
    assert len(filas(primero)) == 1  # La propuesta rechazada no forma parte del informe.
    fila = filas(primero)[0]
    assert (fila['productoId'], fila['actividadId']) == (producto_id, actividad_id)
    assert fila['programado'] == 2.45 and fila['declarado'] is None and fila['verificado'] == 0
    assert fila['cumplimiento'] == 0 and fila['semaforo'] == 'rojo' and fila['sinDeclaracion']
    segundo, _ = api('07', ruta + '&trimestre=2', 200)
    assert len(filas(segundo)) == 1
    fila = filas(segundo)[0]
    assert fila['programado'] is None and fila['sinProgramacion'] and not fila['metaCero']
    assert fila['cumplimiento'] is None and fila['semaforo'] == 'no_aplica'
    assert segundo['areas'][0]['grupos'][0]['distribucion']['noAplica'] == 1
    filtrado, _ = api('03', ruta + f'&trimestre=1&productoId={producto_id}&responsable={responsable}&dependenciaId={AREA_1}&semaforo=rojo', 200)
    assert filtrado == primero
    for filtro in [f'productoId={uuid4()}', f'dependenciaId={uuid4()}', 'responsable=cuenta-ajena', f'ejeId={uuid4()}', 'semaforo=verde']:
        vacio, _ = api('03', ruta + '&' + filtro, 200)
        assert vacio['areas'] == [] and vacio['institucion']['grupos'] == []
    ajeno, _ = api('12', ruta + f'&dependenciaId={AREA_1}', 200)
    assert ajeno['areas'] == [] and ajeno['institucion']['grupos'] == []
    api('03', ruta + '&semaforo=inventado', 422)
    api('03', ruta + '&trimestre=5', 422)
    assert api('03', '/poas/informe?anio=9999&trimestre=4', 200)[0]['hasta'] == '9999-12-31'
    print('RF046/047/058: informe HTTP conserva actividades sin programación, excluye rechazados, '
          'separa declaración y verificación y aplica filtros, totales y ámbito sin SQL.')
