from datetime import datetime, timezone
from uuid import uuid4
from incorporacion_srs import publicar_base
from participacion_srs import sql


def comprobar(api):
    hoy = datetime.now(timezone.utc).date()
    mes = 1 + 3 * ((hoy.month-1)//3)
    periodo = f'{hoy.year}-{mes:02d}-01'
    path, actividad = publicar_base(api, hoy.year, mes)
    plan = path.split('/')[-1]
    ejec = path + '/ejecucion'
    cierre = ejec + '/cierres?periodo='
    api('03', cierre + f'{hoy.year+1}-01-01', 422, 'POST', {})
    api('03', cierre + periodo, 422, 'POST', {})
    avance, ev = uuid4(), uuid4()
    sql(f"""INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado)
        VALUES('{avance}','{plan}','{actividad}','{periodo}',1,'Cumplimiento total');
        INSERT INTO sisplan.poa_evidencia(id,ejecucion_id,version,tipo,referencia)
        VALUES('{ev}','{avance}',1,'acta','Acta de cumplimiento');
        INSERT INTO sisplan.poa_archivo_evidencia(evidencia_id,contenido) VALUES('{ev}','Acta');""")
    api('03', cierre + periodo, 422, 'POST', {})
    revision = ejec + '/evidencias/' + str(ev) + '/revision'
    api('06', revision, 200, 'POST', dict(estado='validada'))
    corte = api('03', cierre + periodo, 201, 'POST', {})[0]
    assert corte['resultado']['actividades'][0]['verificado'] == 1
    api('03', cierre + periodo, 409, 'POST', {})
    api('06', revision, 404, 'POST', dict(estado='observada', observacion='Después del cierre'))
    assert api('03', ejec, 200)[0]['cierres'][0]['resultado'] == corte['resultado']
    print('Cierre anticipado: futuro, incompleto, pendiente, verificado e irrepetible PASS')
