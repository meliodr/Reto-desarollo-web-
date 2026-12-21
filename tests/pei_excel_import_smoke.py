"""Prueba RF061-062 con matriz DIGEMAPS original o de prueba y API/BD desechables."""
import json, os, uuid
from pathlib import Path
from io import BytesIO
from xml.sax.saxutils import escape
from zipfile import ZipFile
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def matriz_catalogo(bloques=False):
    """Partes de la hoja que consume el importador cuando CI no tiene el Excel original."""
    catalogo = Path(__file__).resolve().parents[1] / 'backend/Catalogos/digemaps.json'
    filas = [('Eje', 'Objetivo', 'Resultado', 'Indicador', 'Línea de Acción')]
    for eje in json.loads(catalogo.read_text(encoding='utf-8')):
        for o in eje['objetivos']:
            filas.append((eje['nombre'], o['descripcion'], o['resultadoEsperado'], o['indicador'], o['lineaAccion']))
    combinaciones = ''
    if bloques:
        # Sin título en A6, el segundo bloque no debe recibir el título de A4.
        filas = [filas[0], ('Eje Uno', 'x. Primero', 'Resultado', 'Indicador', 'Acción'),
                 ('', 'X. Segundo', '', '', 'Acción'), ('', 'Y. Tercero', 'Resultado', 'Indicador', 'Acción'),
                 ('', 'Z. Cuarto', 'Resultado', 'Indicador', 'Acción'), ('', 'W. Quinto', 'Resultado', 'Indicador', 'Acción')]
        combinaciones = '<mergeCells count="2"><mergeCell ref="A4:A5"/><mergeCell ref="A6:A7"/></mergeCells>'
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    rows = []
    for n, fila in enumerate(filas, 3):
        cells = ''.join(f'<c r="{col}{n}" t="inlineStr"><is><t>{escape(text)}</t></is></c>'
                        for col, text in zip('ABCDE', fila, strict=True))
        rows.append(f'<row r="{n}">{cells}</row>')
    buf = BytesIO()
    with ZipFile(buf, 'w') as z:
        # Una parte no consumida por el lector lleva el archivo sobre los 128 KiB
        # de las rutas JSON ordinarias, dentro del límite XLSX de 3 MB.
        z.writestr('docProps/custom.xml', '<Properties>' + ' ' * 131072 + '</Properties>')
        z.writestr('xl/workbook.xml', f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr('xl/worksheets/sheet1.xml', f'<worksheet xmlns="{ns}"><sheetData>{"".join(rows)}</sheetData>{combinaciones}</worksheet>')
    return buf.getvalue()

base=os.getenv('SISPLAN_API_BASE','http://127.0.0.1:5080/api/v1').rstrip('/')
headers={'Authorization':'Bearer '+os.environ['SISPLAN_ANALISTA_TOKEN'],'X-Institucion-Id':os.getenv('SISPLAN_INSTITUCION_ID','00000000-0000-4000-8000-000000000001'),'Accept':'application/json'}
def call(path,status,method='GET',payload=None,extra=None):
 h=headers|(extra or {}); body=None
 if payload is not None:h['Content-Type']='application/json';body=json.dumps(payload).encode()
 try:r=urlopen(Request(base+path,data=body,headers=h,method=method),timeout=25)
 except HTTPError as e:r=e
 with r:
  data=r.read();assert r.status==status,(path,r.status,status,data[:500])
  return (json.loads(data) if data else None),r.headers
pei,_=call('/peis',201,'POST',{'nombre':'PEI DIGEMAPS '+uuid.uuid4().hex[:8],'tipo':'ordinario','fechaInicio':'2035-01-01','fechaFin':'2038-12-31','mision':'','vision':'','valores':''})
path=f"/peis/{pei['id']}/excel"
archivo = os.environ.get('SISPLAN_MATRIZ_PEI')
blob = Path(archivo).read_bytes() if archivo else matriz_catalogo()
assert len(blob)<3_000_000
def preparar(libro):
    req = Request(base+path, data=libro, headers=headers | {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
    with urlopen(req, timeout=30) as respuesta:
        assert respuesta.status == 200
        return json.load(respuesta)

bloques = preparar(matriz_catalogo(bloques=True))
revision = bloques['revision']
assert [o['eje'] for o in revision['objetivos']] == ['Eje Uno', 'Eje Uno', '', '', '']
hallazgos = {(e['fila'], e['campo']) for e in revision['incidencias']}
assert hallazgos == {(6, 'eje'), (7, 'eje'), (8, 'eje'), (4, 'código'), (5, 'código'),
                     (5, 'resultado'), (5, 'indicador')}, hallazgos
ruta = path + '/' + bloques['id'] + '/confirmar'
error, _ = call(ruta, 400, 'POST', {'objetivos': revision['objetivos']})
assert set(error['errors']) == {f'fila {n}: {campo}' for n, campo in hallazgos}
assert not call(path, 200)[0]['confirmada']
assert call(f"/peis/{pei['id']}/mapa", 200)[0]['ejes'] == []

if os.environ.get('SISPLAN_CI_INTERNA') == '1':
    from playwright.sync_api import expect, sync_playwright
    from f0_interfaz import WEB, entrar_como_multi, etapa_chromium

    with sync_playwright() as pw, pw.chromium.launch() as browser, etapa_chromium('recuperar correcciones del Excel PEI'):
        page = browser.new_page()
        entrar_como_multi(page, os.environ['SISPLAN_F0_PASSWORD'], os.environ['SISPLAN_F0_TOTP_SEED'])
        page.goto(WEB + '/peis/' + pei['id'])
        panel = page.locator('app-pei-excel')
        fila = panel.locator('details').filter(has_text='Fila 6 ·')
        fila.locator('summary').click()
        eje = fila.get_by_label('Eje', exact=True)
        eje.fill('Nuevo eje local')
        envios = []

        def desconectar(route):
            envios.append(route.request.method)
            route.abort('internetdisconnected')

        page.route('**/excel/*/confirmar', desconectar)
        panel.get_by_role('button', name='Confirmar todas las filas').click()
        expect(panel.get_by_role('alert')).to_be_visible()
        page.reload()
        fila.locator('summary').click()
        expect(eje).to_have_value('Nuevo eje local')
        expect(panel.get_by_role('status')).to_contain_text('sin confirmación')
        assert envios == ['POST'], envios
    print('RF-059/062: Chromium recuperó la corrección Excel del PEI sin repetir el envío.')

stage = preparar(blob)
items=stage['revision']['objetivos'];assert len(items)==20 and len({x['eje'] for x in items})==6 and not stage['revision']['incidencias']
call(path,200);confirm=path+'/'+stage['id']+'/confirmar';call(confirm,400,'POST',{'objetivos':items[:-1]})
call(confirm, 400, 'POST', {'objetivos': items[:-1] + [None]})
call(confirm, 400, 'POST', {'objetivos': items[:-1] + [items[0]]})
assert call(f"/peis/{pei['id']}/mapa",200)[0]['ejes']==[]
call(confirm,200,'POST',{'objetivos':items});mapa,_=call(f"/peis/{pei['id']}/mapa",200)
assert len(mapa['ejes'])==6 and sum(len(e['objetivos']) for e in mapa['ejes'])==20
assert sum(len(o['indicadores']) for e in mapa['ejes'] for o in e['objetivos'])==20
objetivos=[o for eje in mapa['ejes'] for o in eje['objetivos']]; assert all(any(o['descripcion']==fila['nombre'] for o in objetivos) for fila in items), 'Descripción original truncada'
assert call(path,200)[0]['confirmada'];call(confirm,409,'POST',{'objetivos':items})
print('RF061-062 PEI:', 'matriz original' if archivo else 'matriz de catálogo', ' (6 ejes, 20 objetivos/indicadores), omisión no persistió, confirmación e idempotencia verificadas.')