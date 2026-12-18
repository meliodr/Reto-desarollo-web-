"""RF-006/007: solo en el ensayo desechable, con las identidades F0 reales."""
import json
import sys
from pathlib import Path
from f2_f3_avance import requests


def comprobar(api):
    base = '/administracion/accesos'
    ruta = base + '/solicitudes'
    api('04', base + '/miembros', 403)
    miembros, _ = api('02', base + '/miembros', 200)
    sujeto = api('04', '/sesion', 200)[0]['actor']['sujeto']
    persona = next(m for m in miembros if m['sujeto'] == sujeto)
    assert persona['activa'] and not any(m['rol'] == 'SuperAdministrador' for m in miembros)
    for operacion, aprobar, antes, despues in [
        ('deshabilitar', False, 200, 200), ('deshabilitar', True, 200, 403), ('reactivar', True, 403, 200)
    ]:
        cambio = dict(objetivoEmisor=persona['emisor'], objetivoSujeto=sujeto,
                      operacion=operacion, motivo='Ensayo de gestión institucional')
        api('04', ruta, 403, 'POST', cambio)
        solicitud, _ = api('02', ruta, 201, 'POST', cambio)
        api('02', ruta, 409, 'POST', cambio)
        api('04', '/poas', antes)
        decision = ruta + '/' + solicitud['id'] + '/decision'
        datos = dict(aprobar=aprobar, observacion='Decisión del ensayo')
        api('02', decision, 403, 'POST', datos)
        api('01', decision, 200, 'POST', datos)
        api('04', '/poas', despues)
        historial, _ = api('01', ruta, 200)
        assert next(s['estado'] for s in historial if s['id'] == solicitud['id']) == ('aprobada' if aprobar else 'rechazada')
    print('RF006/007: rechazo, aprobación separada, bloqueo con token previo y reactivación comprobados.')


if __name__ == '__main__':
    comprobar(requests('http://127.0.0.1:5080/api/v1', json.loads(Path(sys.argv[1]).read_text())))
