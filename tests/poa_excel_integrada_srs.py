"""RF-061/062 y RF-034/036: incorporación integrada, explícita y atómica por HTTP."""
from io import BytesIO
import json
from urllib.request import Request, urlopen
from uuid import uuid4
from xml.sax.saxutils import escape
from zipfile import ZipFile
from pathlib import Path
import yaml
from jsonschema import Draft202012Validator

from f0_smoke import A, AREA_1, B


def matriz(anio, eje, involucrados=''):
    """Libro mínimo de ensayo, sin adjuntos del usuario ni fórmulas externas."""
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    def row(n, cells):
        return f'<row r="{n}">' + ''.join(f'<c r="{c}{n}" t="inlineStr"><is><t>{escape(v)}</t></is></c>' for c, v in cells.items()) + '</row>'
    filas = [row(3, {'C': 'Instituto Horizonte'}), row(5, {'C': str(anio)}), row(7, {'B': 'Planificación'}),
             row(9, {'C': 'Producto', 'D': 'Actividad', 'I': 'Mensual'})]
    for n, declarado in ((12, eje), (13, 'Eje 4 declarado por la matriz')):
        filas.append(row(n, {'B': declarado, 'C': f'Producto {n}', 'D': f'Actividad {n}', 'E': 'unidad', 'G': involucrados, 'H': '1', 'I': '0', 'K': '1', 'V': 'Cargo por revisar'}))
    buffer = BytesIO()
    with ZipFile(buffer, 'w') as book:
        book.writestr('xl/workbook.xml', f'<workbook xmlns="{ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Matriz POA" sheetId="1" r:id="rId1"/></sheets></workbook>')
        book.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
        book.writestr('xl/worksheets/sheet1.xml', f'<worksheet xmlns="{ns}"><sheetData>{"".join(filas)}</sheetData></worksheet>')
    return buffer.getvalue()


def comprobar(api, base, token, pei, eje, objetivo):
    plan, _ = api('04', '/poas', 201, 'POST', {'anio': 2264, 'peiId': pei['id'], 'dependenciaId': AREA_1})
    path = '/poas/' + plan['id']
    detalle, headers = api('04', path + '/programacion', 200)
    tag = headers['ETag']
    req = Request(base + path + '/excel', data=matriz(2264, eje['nombre']), headers={
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Authorization': 'Bearer ' + token, 'X-Institucion-Id': A, 'If-Match': tag})
    with urlopen(req, timeout=15) as response:
        assert response.status == 200
        carga = json.load(response)
    contrato=yaml.safe_load((Path(__file__).resolve().parents[1]/'contracts/pei.openapi.yaml').read_text(encoding='utf-8'))
    Draft202012Validator({'components': contrato['components'], '$ref': '#/components/schemas/RevisionExcelPoa'}).validate(carga)
    assert carga['estrategia']['versionId'] == pei['versionId']
    assert any(e['id'] == eje['id'] for e in carga['estrategia']['ejes'])
    assert api('04', path + '/excel', 200)[0]['estrategia'] == carga['estrategia']
    responsable = detalle['responsables'][0]
    filas = [dict(filaExcel=f['filaExcel'], codigo=str(f['filaExcel']), producto=f['producto'], actividad=f['actividad'],
        unidad='unidad', meta='1', meses=['0', None, '1'] + [None] * 9, regla='acumulativa', responsable=responsable,
        inicio='2264-01-01', fin='2264-12-31', ejeId=eje['id'], objetivoId=objetivo['id']) for f in carga['revision']['filas']]
    ruta = path + f"/excel/{carga['id']}/confirmar"
    api('07', ruta, 403, 'POST', {'filas': filas}, tag)
    api('10', ruta, 404, 'POST', {'filas': filas}, tag, institution=B)
    api('04', ruta, 422, 'POST', {'filas': [None, filas[1]]}, tag)
    for cambios, campo in (({'ejeId': None}, 'ejeId'), ({'ejeId': str(uuid4())}, 'ejeId'),
                            ({'objetivoId': str(uuid4())}, 'objetivoId'), ({}, 'motivoAlineacion')):
        propuesta = [filas[0], dict(filas[1], **cambios)]
        error, _ = api('04', ruta, 422, 'POST', {'filas': propuesta}, tag)
        assert f'fila 13: {campo}' in error['errors'], error
        actual, cabecera = api('04', path + '/programacion', 200)
        assert not actual['productos'] and not actual['actividades'] and cabecera['ETag'] == tag
        assert not api('04', path + '/excel', 200)[0]['confirmada']
        assert not api('04', path + '/alineacion', 200)[0]['productos']
    filas[1]['motivoAlineacion'] = 'Planificación corrigió la referencia del Excel al eje vigente, tras cotejar sus objetivos.'
    api('05', ruta, 422, 'POST', {'filas': filas}, tag)
    assert not api('04', path + '/programacion', 200)[0]['productos']
    result, nueva = api('04', ruta, 200, 'POST', {'filas': filas}, tag)
    assert result['incorporadas'] == 2 and nueva['ETag'] != tag
    alineacion, _ = api('07', path + '/alineacion', 200)
    assert len(alineacion['productos']) == 2 and all(not p['pendiente'] for p in alineacion['productos'])
    corregido = next(p for p in alineacion['productos'] if p['producto'] == 'Producto 13')
    assert corregido['ejeDeclarado'] == 'Eje 4 declarado por la matriz' and corregido['ejeId'] == eje['id']
    assert corregido['resolucion'] == 'corregido' and len(corregido['historial']) == 2
    assert any(h['codigo'] == 'denominacion_distinta' for h in corregido['hallazgos'])
    assert any(h['motivo'] == filas[1]['motivoAlineacion'] for h in corregido['historial'])
    actual, _ = api('04', path + '/programacion', 200)
    assert len(actual['productos']) == len(actual['actividades']) == 2
    assert all(p['estado'] == 'borrador' for p in actual['productos'])
    assert all(p['dependenciaId'] == AREA_1 for p in actual['productos'])
    assert all(a['meses'][:3] == ['0', None, '1'] for a in actual['actividades'])
    api('04', ruta, 409, 'POST', {'filas': filas}, nueva['ETag'])
    print('RF061/062: Excel integrado revisado con eje y objetivo explícitos; errores en la última fila '
          'revierten toda incorporación; Planificación conserva origen, corrección y motivo sin aprobar el POA.')
