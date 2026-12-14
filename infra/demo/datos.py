"""Genera SQL de demostración para una copia local con las cuentas F0."""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile


def hoja(path):
    with ZipFile(path) as libro:
        shared = [''.join(t.text or '' for t in s.iterfind('.//{*}t'))
                  for s in ET.fromstring(libro.read('xl/sharedStrings.xml'))]
        hoja1 = ET.fromstring(libro.read('xl/worksheets/sheet1.xml'))
        for row in hoja1.iterfind('.//{*}row'):
            cells = {}
            for cell in row.iterfind('{*}c'):
                v = cell.findtext('{*}v')
                if v:
                    cells[cell.attrib['r'].rstrip('0123456789')] = shared[int(v)] if cell.get('t') == 's' else v
            yield int(row.attrib['r']), cells


def matrices(pei, poa):
    catalogo = json.loads((Path(__file__).resolve().parents[2]/'backend/Catalogos/digemaps.json').read_text())
    datos = {o['codigo']: (e['nombre'], o) for e in catalogo for o in e['objetivos']}
    eje = ''
    objetivos = []
    for n, row in hoja(pei):
        if 4 <= n <= 23:
            eje = row.get('A', eje)
            nombre, o = datos[f'DIG-{n:02}']
            if [eje, *(row[c] for c in 'BCDE')] != [nombre, o['descripcion'], o['resultadoEsperado'], o['indicador'], o['lineaAccion']]:
                raise ValueError(f'El catálogo no coincide con DIGEMAPS fila {n}')
            objetivos.append(dict(o, eje=eje))
    actividades = [dict(producto=r['C'].strip(), nombre=r.get('D','').strip(), unidad=r.get('E','').strip(), meses=[r.get(c) for c in 'IJKLMNOPQRST']) for n,r in hoja(poa) if n>=12 and r.get('C','').strip().startswith('Producto')]
    if len(objetivos)!=20 or not actividades:
        raise ValueError('Revisa las matrices de referencia')
    return objetivos, actividades

if __name__ == '__main__':
    objetivos, actividades = matrices(*sys.argv[1:])
    sql = Path(__file__).with_name('datos.sql').read_text()
    for key, values in [('objetivos',objetivos),('actividades',actividades)]:
        sql = sql.replace(':'+key, "'"+json.dumps(values,ensure_ascii=False).replace("'", "''")+"'::jsonb")
    print(sql)