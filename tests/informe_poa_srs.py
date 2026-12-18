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
    assert primero['versiones'] == [1] and primero['version'] == 1
    assert fila['estado'] == 'sin_declaracion'
    assert api('07', ruta + '&trimestre=1&version=1&estado=sin_declaracion', 200)[0] == primero
    assert (fila['productoId'], fila['actividadId']) == (producto_id, actividad_id)
    assert fila['programado'] == 2.45 and fila['declarado'] is None and fila['verificado'] == 0
    assert fila['cumplimiento'] == 0 and fila['semaforo'] == 'rojo' and fila['sinDeclaracion']
    for grupo in [primero['areas'][0], primero['institucion']]:
        assert grupo['grupos'][0]['totales'] == dict(programado=2.45, declarado=None, verificado=0, cumplimiento=0)
    segundo, _ = api('07', ruta + '&trimestre=2', 200)
    assert len(filas(segundo)) == 1
    fila = filas(segundo)[0]
    assert fila['programado'] is None and fila['sinProgramacion'] and not fila['metaCero']
    assert fila['estado'] == 'sin_programacion'
    assert api('07', ruta + '&trimestre=2&estado=sin_programacion', 200)[0] == segundo
    assert fila['cumplimiento'] is None and fila['semaforo'] == 'no_aplica'
    assert segundo['areas'][0]['grupos'][0]['distribucion']['noAplica'] == 1
    for grupo in [segundo['areas'][0], segundo['institucion']]:
        assert grupo['grupos'][0]['totales'] == dict(programado=None, declarado=None, verificado=None, cumplimiento=None)
    filtrado, _ = api('03', ruta + f'&trimestre=1&productoId={producto_id}&responsable={responsable}&dependenciaId={AREA_1}&semaforo=rojo', 200)
    assert filtrado == primero
    for filtro in [f'productoId={uuid4()}', f'dependenciaId={uuid4()}', 'responsable=cuenta-ajena', f'ejeId={uuid4()}', 'semaforo=verde',
                   'version=999', 'estado=verificada']:
        vacio, _ = api('03', ruta + '&' + filtro, 200)
        assert vacio['areas'] == [] and vacio['institucion']['grupos'] == []
    ajeno, _ = api('12', ruta + f'&dependenciaId={AREA_1}', 200)
    assert ajeno['areas'] == [] and ajeno['institucion']['grupos'] == []
    assert ajeno['versiones'] == [] and ajeno['version'] is None
    api('03', ruta + '&version=0', 422)
    api('03', ruta + '&estado=inventado', 422)
    api('03', ruta + '&semaforo=inventado', 422)
    api('03', ruta + '&trimestre=5', 422)
    assert api('03', '/poas/informe?anio=9999&trimestre=4', 200)[0]['hasta'] == '9999-12-31'
    print('RF046/047/058: informe HTTP conserva actividades sin programación, excluye rechazados, '
          'separa declaración y verificación y aplica filtros, totales y ámbito sin SQL.')
