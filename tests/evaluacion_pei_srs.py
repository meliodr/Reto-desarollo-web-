"""RF-017: evaluación final por API del PEI histórico, sin SQL ni evaluación intermedia obligatoria."""
from copy import deepcopy
from pathlib import Path
from uuid import uuid4

import yaml
from jsonschema import Draft202012Validator, RefResolver

from f0_smoke import B


def comprobar(api, historico, objetivo_id, indicadores):
    ruta = f'/pei-versiones/{historico["versionId"]}/evaluacion-final'
    consulta, _ = api('04', ruta, 200)
    contrato = yaml.safe_load((Path(__file__).resolve().parents[1] / 'contracts/pei.openapi.yaml').read_text(encoding='utf-8'))
    resolver = RefResolver.from_schema(contrato)
    Draft202012Validator(contrato['components']['schemas']['ContextoEvaluacionFinalPei'], resolver=resolver).validate(consulta)
    assert consulta['plan']['concluido'] and consulta['puedeRegistrar'] and consulta['evaluacion'] is None
    contexto = consulta['objetivos']
    objetivo = next(o for o in contexto if o['id'] == objetivo_id)
    resultados = {i['id']: i['medicion'] for i in objetivo['indicadores']}
    assert resultados[indicadores[0]]['valor'] == 75 and not resultados[indicadores[0]]['cumple']
    assert resultados[indicadores[1]]['valor'] == 100 and resultados[indicadores[1]]['cumple']
    propuesta = {
        'resultadosFinales': 'Se concluye el período con un resultado pendiente de continuidad.',
        'riesgos': 'Se conserva el análisis de riesgos de la versión evaluada.',
        'leccionesAprendidas': 'Programar la capacidad disponible y comprobar las evidencias durante la ejecución.',
        'objetivos': [{'id': o['id'], 'estado': 'pendiente' if o['id'] == objetivo_id else 'no_evaluable',
                       'balance': 'Se requiere continuidad.' if o['id'] == objetivo_id else 'No se dispone de una conclusión final verificable.'} for o in contexto],
    }
    api('07', ruta, 403, 'POST', propuesta)
    api('08', ruta, 403, 'POST', propuesta)
    api('10', ruta, 404, institution=B)
    api('04', ruta, 422, 'POST', dict(propuesta, leccionesAprendidas=' '))
    api('04', ruta, 422, 'POST', dict(propuesta, objetivos=propuesta['objetivos'][:-1]))
    otro = deepcopy(propuesta); otro['objetivos'][0]['id'] = str(uuid4())
    api('04', ruta, 422, 'POST', otro)
    api('04', ruta, 422, 'POST', dict(propuesta, objetivos=propuesta['objetivos'] + [propuesta['objetivos'][0]]))
    assert api('07', ruta, 200)[0]['evaluacion'] is None
    registrado, _ = api('03', ruta, 201, 'POST', propuesta)
    Draft202012Validator(contrato['components']['schemas']['EvaluacionFinalPei'], resolver=resolver).validate(registrado)
    assert registrado['versionId'] == historico['versionId'] and registrado['fecha'] and registrado['sujeto']
    assert registrado['datos']['contexto'] == contexto
    assert registrado['datos']['leccionesAprendidas'] == propuesta['leccionesAprendidas']
    api('04', ruta, 409, 'POST', dict(propuesta, resultadosFinales='No reemplaza la evaluación registrada'))
    auditor, _ = api('07', ruta, 200)
    assert not auditor['puedeRegistrar'] and auditor['evaluacion'] == registrado
    assert api('04', ruta, 200)[0]['evaluacion'] == registrado
    assert any(e['entidad'] == 'pei_evaluacion_final' and e['referencia'] == registrado['id'] for e in api('07', '/auditoria', 200)[0])
    print('RF017: evaluación final por Planificación, versión y mediciones conservadas, objetivos y lecciones '
          'registrados una sola vez, consulta del Auditor sin escritura y separación institucional.')


def comprobar_vigente(api, version):
    ruta = version + '/evaluacion-final'
    data, _ = api('04', ruta, 200)
    assert not data['plan']['concluido'] and not data['puedeRegistrar']
    propuesta = dict(resultadosFinales='Aún vigente', riesgos='En seguimiento', leccionesAprendidas='No concluir anticipadamente',
        objetivos=[dict(id=o['id'], estado='pendiente', balance='En ejecución') for o in data['objetivos']])
    api('04', ruta, 409, 'POST', propuesta)
    assert api('07', ruta, 200)[0]['evaluacion'] is None
