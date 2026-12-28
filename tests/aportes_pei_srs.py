from uuid import uuid4
from alineacion_srs import modulo_pei
from incorporacion_srs import publicar_base
from participacion_srs import sql


def comprobar(api, publicar_indicadores):
    modulo_pei(True)
    try:
        version, eje, objetivo, ids = publicar_indicadores(api, 2360)
        path, actividad = publicar_base(api, 2361, 1, (version, eje, objetivo))
        follow = f'/pei-versiones/{version}/seguimiento'
        ruta = follow + '/aportes?indicadorId=' + ids['Cantidad'] + '&periodo=2361-01-01'
        manual = api('04', follow, 200)[0]
        config = [{'actividadId': actividad, 'metaAporte': 10}]
        api('07', ruta, 403, 'PUT', config)
        api('04', ruta, 422, 'PUT', config + config)
        assert api('04', ruta, 200, 'PUT', config)[0]['total'] == 0
        avance, ev = uuid4(), uuid4()
        sql(f"""INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado)
            VALUES('{avance}','{path.split('/')[-1]}','{actividad}','2361-01-01',1,'Entrega');
            INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia)
            VALUES('{ev}','{avance}',1,'acta','Entrega');
            INSERT INTO sisplan.poa_archivo_evidencia(evidencia_id,contenido) VALUES('{ev}','Acta');""")
        assert api('04', ruta, 200)[0]['total'] == 0
        api('06', path + '/ejecucion/evidencias/' + str(ev) + '/revision', 200, 'POST', {'estado': 'validada'})
        assert api('04', ruta, 200)[0]['total'] == 10
        assert api('04', ruta, 200, 'PUT', config)[0]['total'] == 10
        assert api('04', ruta, 200, 'PUT', [{'actividadId': actividad}])[0]['total'] == 1
        assert api('04', follow, 200)[0] == manual
        print('PEI-POA: aportes proporcionales y directos verificados, sin duplicar ni alterar mediciones PASS')
    finally:
        modulo_pei(False)
