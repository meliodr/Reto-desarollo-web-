"""Guardado y persistencia de programación y medición en Chromium con MFA."""

import argparse
import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from f0_interfaz import A, WEB, captura, entrar_como, entrar_como_multi, etapa_chromium
from f0_smoke import AREA_1
from evidencia_archivo_srs import contenido_prueba


def comprobar_ancho(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")


def permanecer_en_formulario(page, back):
    current_url = page.url
    messages = []

    def dismiss(dialog):
        messages.append(dialog.message)
        dialog.dismiss()

    page.once("dialog", dismiss)
    back.click()
    assert messages and "descartar" in messages[0]
    expect(page).to_have_url(current_url)


def programar(page, directory):
    page.goto(WEB + "/poas")
    page.get_by_role("button", name="Crear POA", exact=True).click()
    page.get_by_label("Año del POA").fill("2316")
    page.get_by_label("Dependencia", exact=True).select_option(AREA_1)
    page.get_by_role("button", name="Guardar POA", exact=True).click()
    row = page.get_by_role("row").filter(has=page.get_by_role("link", name="2316", exact=True))
    for name in ("2316", "Planificación", "Borrador"):
        cell = row.get_by_role("cell", name=name, exact=True)
        expect(cell).to_be_visible()
        rect = cell.bounding_box()
        assert rect and rect["x"] >= 0 and rect["x"] + rect["width"] <= 391
    page.get_by_role("link", name="Programar este POA", exact=True).click()
    expect(page.get_by_role("heading", name="POA 2316", exact=True)).to_be_visible()
    with etapa_chromium('cancelar y confirmar la eliminación de un producto sin dependencias'):
        page.get_by_label("Nombre del producto").fill("Producto temporal")
        page.get_by_role("button", name="Agregar producto", exact=True).click()
        eliminar = page.get_by_role("button", name="Eliminar producto Producto temporal", exact=True)
        page.once('dialog', lambda dialog: dialog.dismiss())
        eliminar.click()
        expect(eliminar).to_be_visible()
        page.once('dialog', lambda dialog: dialog.accept())
        with page.expect_response(lambda r: '/productos/' in r.url and r.request.method == 'DELETE') as baja:
            eliminar.click()
        assert baja.value.status == 204 and baja.value.request.headers.get('if-match')
        expect(eliminar).to_have_count(0)
    page.get_by_label("Nombre del producto").fill("Capacitación operativa")
    page.get_by_label("Descripción del producto").fill("Formación del equipo en los procesos operativos")
    page.get_by_label("Responsable principal", exact=True).select_option(index=1)
    page.get_by_role("button", name="Agregar producto", exact=True).click()
    page.get_by_label("Producto", exact=True).select_option(label="Capacitación operativa")
    page.get_by_label("Nombre de la actividad").fill("Formar al equipo")
    page.get_by_label("Medio de verificación", exact=True).fill("Acta firmada de la capacitación")
    page.get_by_label("Meta física").fill("3,25")
    page.get_by_label("Cómo se mide la meta").select_option("valor_final")
    page.get_by_label("Enero", exact=True).fill("1")
    page.get_by_label("Marzo", exact=True).fill("3,25")
    page.get_by_label("Unidad de medida").select_option("unidad")
    page.get_by_label("Responsable de área").select_option(index=1)
    page.get_by_label("Inicio", exact=True).fill("2316-01-01")
    page.get_by_label("Fin", exact=True).fill("2316-12-31")
    page.reload()
    expect(page.get_by_text('Actividad recuperada en esta pestaña. No se ha enviado.')).to_be_visible()
    expect(page.get_by_label('Marzo', exact=True)).to_have_value('3,25')
    permanecer_en_formulario(page, page.locator("main .back-link"))
    expect(page.get_by_label("Nombre de la actividad")).to_have_value("Formar al equipo")
    expect(page.get_by_label("Meta física")).to_have_value("3,25")
    with page.expect_response(lambda r: "/actividades/" in r.url and r.request.method == "PUT") as saved:
        page.get_by_role("button", name="Guardar actividad", exact=True).click()
    assert saved.value.ok and saved.value.request.headers.get("if-match")
    page.get_by_role("button", name="Remitir a Área", exact=True).click()
    expect(page.get_by_text("Estado del producto: En revisión de Área", exact=True).first).to_be_visible()
    expect(page.get_by_role("button", name="Remitir a Área", exact=True)).to_have_count(0)
    page.reload()
    expect(page.get_by_text(re.compile(r"Formar al equipo · 3\.2500"))).to_be_visible()
    with etapa_chromium('comprobar el enlace de regreso y desplegar el cronograma con teclado'):
        enlace = page.locator('main .back-link')
        expect(enlace).to_be_visible()
        assert 'underline' in enlace.evaluate('(a) => getComputedStyle(a).textDecorationLine')
        cronograma = page.locator('main summary').filter(has_text='Cronograma mensual').first
        expect(cronograma).to_be_visible()
        assert cronograma.evaluate('(el) => el.getBoundingClientRect().height >= 44')
        cronograma.focus()
        cronograma.press('Enter')
        expect(cronograma).to_be_focused()
        expect(cronograma.locator('..')).to_have_js_property('open', True)
        comprobar_ancho(page)
        cronograma.press('Space')
        expect(cronograma.locator('..')).to_have_js_property('open', False)
    with etapa_chromium('cancelar y confirmar la retirada de la aprobación inicial'):
        retirada=page.get_by_role('button',name='Retirar solicitud',exact=True)
        expect(retirada).to_be_visible()
        page.once('dialog',lambda dialog:dialog.dismiss())
        retirada.click()
        expect(page.get_by_text('Estado del producto: En revisión de Área',exact=True)).to_be_visible()
        page.once('dialog',lambda dialog:dialog.accept())
        with page.expect_response(lambda r:r.url.endswith('/transiciones') and r.request.method=='POST') as retiro:
            retirada.click()
        assert retiro.value.status==200 and retiro.value.request.headers.get('if-match')
        expect(page.get_by_text('Estado del producto: Borrador',exact=True)).to_be_visible()
        page.reload()
        expect(page.get_by_role('button',name='Retirar solicitud',exact=True)).to_have_count(0)
        page.get_by_role('button',name='Remitir a Área',exact=True).click()
        expect(page.get_by_text('Estado del producto: En revisión de Área',exact=True)).to_be_visible()
    print('RF029 retirada inicial Chromium PASS: cancelación, confirmación, relectura y nueva remisión.')
    comprobar_ancho(page)
    captura(page, directory, "f2-programacion-390.png")
    if os.environ.get('SISPLAN_CI_DESECHABLE')=='1':
        page.goto(WEB+'/poas')
        with etapa_chromium('contrastar declaraciones y actividades pendientes en el cierre de 2001'):
            page.get_by_role('link',name='2001',exact=True).click()
            page.get_by_role('link',name='Consultar avances, evidencias y cierres').click()
            page.locator('summary').filter(has_text='resultado al cierre').first.click()
            resumen = page.get_by_role('region',name='Cobertura al cierre')
            expect(resumen).to_contain_text('Pendientes de revisión: 1 · Sin reporte: 0')
            expect(resumen).to_contain_text('Declaraciones pendientes: 2')
            expect(page.get_by_text('Pendiente: 0.25 unidad',exact=False)).to_have_count(2)
            expect(page.get_by_text('Verificado: 0.5 unidad (50 %)',exact=True)).to_be_visible()
            page.goto(WEB+'/poas')
        print('RF055 Chromium PASS: declaraciones pendientes y actividad pendiente diferenciadas en el cierre.')
        with etapa_chromium('abrir la programación histórica de 2002'):
            page.get_by_role('link',name='2002',exact=True).click()
        with etapa_chromium('abrir la ejecución desde la programación histórica'):
            page.get_by_role('link',name='Consultar avances, evidencias y cierres').click()
            expect(page.get_by_role('heading',name='Avances y evidencias')).to_be_visible()
        for ancho in (390,1280):
            page.set_viewport_size({'width':ancho,'height':844})
            page.reload()
            with etapa_chromium(f'consultar el rechazo de reprogramación a {ancho} px'):
                panel=page.locator('app-poa-reprogramaciones');panel.locator('summary').click()
                expect(panel.get_by_role('heading',name=re.compile('rechazada'))).to_be_visible()
                expect(panel.get_by_text(re.compile('Resolución de prueba: remitir'))).to_be_visible()
                expect(panel.get_by_text(re.compile('Resolución de prueba: rechazar'))).to_be_visible()
                comprobar_ancho(page)
            with etapa_chromium(f'abrir las dos referencias del cierre a {ancho} px'):
                paneles=page.locator('app-poa-correcciones summary')
                expect(paneles).to_have_count(2)
                for panel in paneles.all(): panel.click()
                actos = page.locator('app-poa-correcciones li').filter(has_text='referencia = Acta firmada 17')
                expect(actos).to_have_count(5)
                expect(actos.last).to_be_visible()
                expect(page.get_by_text('Original: acta · Primera', exact=True)).to_be_visible()
            with etapa_chromium(f'leer el corte original a {ancho} px'):
                corte=page.locator('details').filter(has=page.locator('summary').filter(has_text='resultado al cierre')).first
                corte.locator('summary').click()
                cobertura=corte.get_by_role('region',name='Cobertura al cierre')
                expect(cobertura).to_contain_text('Declaradas: 1 de 2 (50 %)')
                expect(cobertura).to_contain_text('Verificadas: 0 de 2 (0 %)')
                expect(cobertura).to_contain_text('Pendientes de revisión: 1 · Sin reporte: 1')
                expect(corte.get_by_text('Con evidencia sin aceptar al cierre',exact=False)).to_be_visible()
                expect(corte.get_by_text('Omisión: venció la entrega sin reporte.',exact=True)).to_be_visible()
                expect(corte.get_by_text('Semáforo oficial: rojo',exact=True)).to_have_count(2)
                expect(corte.get_by_text('Acción correctiva al cierre: Verificar cobertura con la unidad responsable',exact=True)).to_be_visible()
                nivel=page.get_by_role('combobox',name='Nivel de cumplimiento',exact=True)
                nivel.select_option('rojo')
                expect(corte.get_by_text('Semáforo oficial: rojo',exact=True)).to_have_count(2)
                nivel.select_option('amarillo')
                expect(page.get_by_text('Semáforo oficial: rojo',exact=True)).to_have_count(0)
                nivel.select_option('')
                expect(corte.get_by_text('Acción correctiva al cierre: Verificar cobertura con la unidad responsable',exact=True)).to_have_count(1)
            comprobar_ancho(page)
        with etapa_chromium('contrastar el informe de 2004 con las filas de la API y recuperar filtros'):
            page.goto(WEB + '/poas/informe')
            consultar = page.get_by_role('button', name='Consultar informe')
            expect(consultar).to_be_enabled()
            page.locator('#informe-anio').fill('2004')
            page.locator('#informe-trimestre').select_option('1')
            consultar.click()
            expect(page.locator('.contexto-informe')).to_contain_text('POA 2004')
            filtros = page.get_by_role('button', name='Más filtros')
            filtros.click()
            page.locator('#informe-agrupar').select_option('producto')
            filtros.click()
            with page.expect_response(lambda r: r.request.method == 'GET' and
                                      r.url.startswith(WEB + '/api/v1/poas/informe?') and
                                      'agruparPor=producto' in r.url) as respuesta:
                consultar.click()
            assert respuesta.value.ok
            # Chromium puede liberar el cuerpo de red. Contrastar la tabla con otra lectura
            # de la misma consulta autorizada, sin interceptar ni sustituir la respuesta de Angular.
            lectura = page.request.fetch(respuesta.value.request, max_redirects=0)
            assert lectura.ok
            informe = lectura.json()
            lectura.dispose()
            filas = [r for a in informe['areas'] for g in a['grupos'] for r in g['resultados']]
            assert filas and informe['trimestre'] == 1
            expect(page.locator('.area-informe tbody tr')).to_have_count(len(filas))
            expect(page.locator('.area-informe tbody tr').first).to_contain_text(filas[0]['actividad'])
            actividades = page.locator('.area-informe tbody th a').all_inner_texts()
            assert sorted(a.strip() for a in actividades) == sorted(r['actividad'] for r in filas)
            page.locator('.area-informe tbody a').first.click()
            expect(page.get_by_role('heading', name='Avances y evidencias')).to_be_visible()
            page.go_back()
            expect(page.locator('#informe-agrupar')).to_have_value('producto')
            expect(page.locator('#informe-trimestre')).to_have_value('1')
            expect(page.locator('.area-informe tbody tr')).to_have_count(len(filas))
            comprobar_ancho(page)
        for ancho in (390,1280):
            page.set_viewport_size({'width':ancho,'height':844})
            page.goto(WEB+'/poas')
            with etapa_chromium(f'consultar la continuidad del POA sucesor a {ancho} px'):
                fila=page.get_by_role('row').filter(has=page.get_by_role('link',name='2003',exact=True))
                fila.get_by_role('link',name='Continuidad entre años').click()
                expect(page.get_by_role('heading',name='Producto que avanza · vinculada')).to_be_visible()
                expect(page.get_by_role('link',name='Origen: POA 2002')).to_be_visible()
                expect(page.get_by_text('Metas pendientes: 0.45 unidades')).to_be_visible()
                comprobar_ancho(page)
        print('RF054 Chromium PASS: continuidad visible desde el sucesor a 390 y 1280 px con meta y origen.')
        page.goto(WEB+'/poas');page.get_by_role('link',name='2313',exact=True).click()
        page.get_by_role('link',name='Consultar avances, evidencias y cierres').click()
        expect(page.get_by_role('heading',name='Avances y evidencias')).to_be_visible()
        matriz = Path(os.environ['SISPLAN_MATRIZ_POA']) if os.environ.get('SISPLAN_MATRIZ_POA') else None
        contenido = contenido_prueba(matriz)
        for ancho in (390,1280):
            page.set_viewport_size({'width':ancho,'height':844});page.reload()
            with etapa_chromium(f'descargar el adjunto del avance a {ancho} px'):
                with page.expect_download() as descarga, page.expect_response(lambda r:r.url.endswith('/archivo')) as archivo:
                    page.get_by_role('button',name='Descargar archivo de evidencia').click()
                assert archivo.value.status==200
                assert descarga.value.path().read_bytes()==contenido
                comprobar_ancho(page)
        print('RF038 Chromium PASS: adjunto recuperado byte por byte a 390 y 1280 px.')
        with etapa_chromium('presentar otro adjunto como responsable en móvil'):
            contexto=page.context.browser.new_context(viewport={'width':390,'height':844})
            responsable=contexto.new_page();entrar_como(responsable,os.environ['SISPLAN_F0_PASSWORD'],os.environ['SISPLAN_F0_TOTP_SEED'],'responsable','ResponsableArea')
            responsable.goto(page.url)
            form=responsable.get_by_role('listitem').filter(has=responsable.get_by_text('Un caso atendido',exact=True)).get_by_role('form',name='Presentar evidencia')
            form.get_by_label('Tipo de evidencia').select_option('excel' if matriz else 'acta')
            form.get_by_label('Referencia del soporte').fill('Adjunto móvil')
            archivo_movil = str(matriz) if matriz else {'name':'constancia-ci.txt','mimeType':'text/plain','buffer':b'Constancia de ensayo enviada desde movil.'}
            form.get_by_label('Archivo opcional',exact=False).set_input_files(archivo_movil)
            with responsable.expect_response(lambda r:r.url.endswith('/evidencias') and r.request.method=='POST') as guardado:
                form.get_by_role('button',name='Presentar evidencia').click()
            assert guardado.value.status==201
            adjunto = responsable.get_by_role('button',name='Descargar archivo de evidencia v2: Adjunto móvil',exact=True)
            expect(adjunto).to_be_visible(timeout=15000)
            responsable.reload()
            expect(adjunto).to_be_visible(timeout=15000)
            with responsable.expect_download() as descargado:
                adjunto.click()
            assert descargado.value.path().read_bytes() == (contenido if matriz else archivo_movil['buffer'])
            comprobar_ancho(responsable)
            contexto.close()
        print('RF038 móvil PASS: adjunto presentado, releído y descargado sin alterar sus bytes.')
        print('RF043/055 Chromium PASS: acta corregida y pendiente original consultados a 390 y 1280 px.')


def medir(page, directory):
    with etapa_chromium("abrir y llenar el formulario de medición"):
        page.goto(WEB + "/peis")
        page.get_by_role("link", name="PEI de seguimiento F3", exact=True).click()
        page.get_by_role("link", name="Consultar seguimiento", exact=True).click()
        draft = page.get_by_role("region", name="Registrar medición", exact=True)
        draft.get_by_label("Indicador", exact=True).select_option(label="OE-F3 · Cantidad · Mensual")
        draft.get_by_label("Fecha del período").fill("2320-03-08")
        draft.get_by_label(re.compile("^Valor")).fill("76,25")
        draft.get_by_label("URL HTTPS de la evidencia").fill("https://example.org/acta-marzo")
    with etapa_chromium("cancelar la salida del formulario de medición"):
        permanecer_en_formulario(page, page.locator("main .back-link"))
        expect(draft.get_by_label(re.compile("^Valor"))).to_have_value("76,25")
        expect(draft.get_by_label("URL HTTPS de la evidencia")).to_have_value("https://example.org/acta-marzo")
    with etapa_chromium("guardar y recargar la medición con su evidencia"):
        with page.expect_response(lambda r: r.url.endswith("/seguimiento/mediciones") and r.request.method == "POST") as saved:
            draft.get_by_role("button", name="Registrar medición", exact=True).click()
        assert saved.value.status == 201
        expect(page.get_by_text("Medición registrada para revisión.", exact=True)).to_be_visible()
        page.reload()
        result = page.get_by_role("article").filter(has_text="2320-03-01 a 2320-03-31")
        expect(result.get_by_text("76.25 % de cumplimiento", exact=False)).to_be_visible()
        expect(result.get_by_role("link", name="Abrir evidencia")).to_have_attribute("href", "https://example.org/acta-marzo")
        expect(result.get_by_text('Ficha del indicador · revisión 1', exact=True)).to_be_visible()
    with etapa_chromium("comprobar la unidad y el valor de la variación"):
        variation = page.get_by_role("article").filter(has=page.get_by_role("heading", name="Variación", exact=True))
        expect(variation.get_by_role("heading", name="Variación", exact=True)).to_be_visible()
        result_text = variation.locator(".measurement-result").inner_text()
        assert re.search(r"Variación\s*25\s*%\s*·\s*Meta\s*20\s*%", result_text), repr(result_text)
        expect(variation.locator(".measurement-recorded")).to_have_text("Valor registrado 50 unidad")
        expect(variation.get_by_text('Ficha del indicador · revisión 2', exact=True)).to_be_visible()
        print('RF012 Chromium PASS: mediciones de fichas con revisiones 1 y 2 visibles tras recargar.')
    with etapa_chromium("consultar el historial de intentos de un período"):
        period = page.get_by_role("article").filter(has_text="2320-02-15 a 2320-02-29")
        expect(period).to_have_count(1)
        expect(period.get_by_text("Validada", exact=True)).to_be_visible()
        expect(period.get_by_text("Actualiza la evidencia.", exact=True)).to_be_hidden()
        period.get_by_text("Historial de intentos (1)", exact=True).click()
        expect(period.get_by_text("Actualiza la evidencia.", exact=True)).to_be_visible()
    comprobar_ancho(page)
    captura(page, directory, "f3-seguimiento-390.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modulo", choices=("poa", "pei"), required=True)
    parser.add_argument("--capturas", type=Path)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={"width": 390, "height": 844})
        with etapa_chromium(f"guardar y recargar el avance de {args.modulo.upper()}"):
            session = entrar_como_multi(page, os.environ["SISPLAN_F0_PASSWORD"], os.environ["SISPLAN_F0_TOTP_SEED"])
            active = next(m for m in session["instituciones"] if m["id"] == A)
            assert active["modulos"] == {"pei": args.modulo == "pei", "poa": args.modulo == "poa"}
            (programar if args.modulo == "poa" else medir)(page, args.capturas)
        if args.modulo == 'poa' and os.environ.get('SISPLAN_CI_DESECHABLE') == '1':
            from practica_ui import preparar
            with etapa_chromium('preparar y reutilizar un borrador separado de los cierres'):
                preparar(page)
                preparar(page)
        if args.modulo == 'pei':
            with etapa_chromium('abrir desde la bandeja de Dirección la medición enviada por el analista'):
                director = browser.new_page(viewport={'width':390,'height':844})
                entrar_como(director, os.environ['SISPLAN_F0_PASSWORD'], os.environ['SISPLAN_F0_TOTP_SEED'], 'director-plan', 'DirectorPlanificacion')
                enlace=director.get_by_role('link',name=re.compile('Validar medición.*2320-03-31.*Cantidad'))
                expect(enlace).to_be_visible()
                comprobar_ancho(director)
                enlace.click()
                expect(director.get_by_role('article').filter(has_text='2320-03-01 a 2320-03-31')).to_be_visible()
        browser.close()
    print(f"Chromium: guardado, recarga y vista de 390 px en {args.modulo.upper()}.")


if __name__ == "__main__":
    main()
