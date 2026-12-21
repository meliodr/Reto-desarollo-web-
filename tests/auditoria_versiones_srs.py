"""RF-052. Contrasta las referencias auditadas con las versiones devueltas por cada trámite."""


def ultimo_cambio(api, entidad, referencia=None):
    ruta = '/auditoria'
    while True:
        pagina = api('07', ruta, 200)[0]
        for evento in pagina:
            if evento['entidad'] != entidad or (referencia and evento['referencia'] != referencia):
                continue
            assert evento['sujeto'] and evento['emisor'] and evento['fecha'] and evento['institucionId']
            detalle, headers = api('07', f"/auditoria/{evento['id']}", 200)
            assert headers['Cache-Control'] == 'private, no-store'
            assert not {'decisiones', 'actividades', 'evidencia_referencia', 'archivo', 'solicitud', 'resumen'} & detalle.keys()
            return detalle
        assert len(pagina) == 100, (entidad, referencia)
        ruta = f"/auditoria?antesDe={pagina[-1]['id']}"
