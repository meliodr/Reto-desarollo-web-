"""Guardado y persistencia de programación y medición en Chromium con MFA."""

import argparse
import os
import re
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

from f0_interfaz import A, WEB, captura, entrar_como_multi, etapa_chromium
from f0_smoke import AREA_1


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
    page.get_by_label("Nombre del producto").fill("Capacitación operativa")
    page.get_by_role("button", name="Agregar producto", exact=True).click()
    page.get_by_label("Producto", exact=True).select_option(label="Capacitación operativa")
    page.get_by_label("Nombre de la actividad").fill("Formar al equipo")
    page.get_by_label("Meta física").fill("3,25")
    page.get_by_label("Unidad de medida").select_option("unidad")
    page.get_by_label("Responsable de área").select_option(index=1)
    page.get_by_label("Inicio", exact=True).fill("2316-01-01")
    page.get_by_label("Fin", exact=True).fill("2316-12-31")
    permanecer_en_formulario(page, page.locator("main .back-link"))
    expect(page.get_by_label("Nombre de la actividad")).to_have_value("Formar al equipo")
    expect(page.get_by_label("Meta física")).to_have_value("3,25")
    with page.expect_response(lambda r: "/actividades/" in r.url and r.request.method == "PUT") as saved:
        page.get_by_role("button", name="Guardar actividad", exact=True).click()
    assert saved.value.ok and saved.value.request.headers.get("if-match")
    page.get_by_role("button", name="Enviar a revisión de área", exact=True).click()
    expect(page.get_by_text("En revisión de área", exact=True).first).to_be_visible()
    expect(page.get_by_text("Pendiente de aprobación del Director de Área.", exact=True)).to_be_visible()
    page.reload()
    expect(page.get_by_text(re.compile(r"Formar al equipo · 3\.2500"))).to_be_visible()
    comprobar_ancho(page)
    captura(page, directory, "f2-programacion-390.png")

    page.goto(WEB + "/poas")
    page.get_by_role("link", name="2312", exact=True).click()
    expect(page.get_by_text("125,00 % de cumplimiento", exact=False)).to_be_visible()
    expect(page.get_by_text("Sin base de cálculo (meta 0)", exact=False)).to_be_visible()
    comprobar_ancho(page)

    with etapa_chromium("conciliar e imprimir el informe del POA"):
        page.get_by_role("link", name="Ver informe de seguimiento", exact=True).click()
        expect(page.get_by_role("heading", name="Informe de seguimiento del POA 2312")).to_be_visible()
        table = page.get_by_role("table")
        row = table.get_by_role("row").filter(has=page.get_by_role("rowheader", name="Actividad corregida", exact=True))
        for value in ("100,0000", "125,0000", "125,00 %"):
            expect(row.get_by_role("cell", name=value, exact=True)).to_be_visible()
        expect(table.get_by_role("cell", name="Sin base de cálculo (meta 0)")).to_be_visible()
        expect(table.get_by_role("cell", name="Método de cálculo pendiente")).to_be_visible()
        comprobar_ancho(page)

        excel_button = page.get_by_role("button", name="Descargar Excel", exact=True)
        with page.expect_download() as exportacion:
            excel_button.click()
        archivo = exportacion.value
        assert archivo.suggested_filename == "POA-2312-seguimiento.xlsx"
        with ZipFile(archivo.path()) as libro:
            assert libro.testzip() is None
            hoja = ElementTree.fromstring(libro.read("xl/worksheets/seguimiento.xml"))
        filas = hoja.findall("./{*}sheetData/{*}row")
        assert "2312" in filas[0].findtext("./{*}c/{*}is/{*}t")
        celdas = next(fila.findall("{*}c") for fila in filas
                      if any(celda.findtext("./{*}is/{*}t") == "Actividad corregida" for celda in fila))
        assert [celdas[i].findtext("{*}v") for i in (3, 4, 5)] == ["100.0000", "125.0000", "125.00"]

        print_button = page.get_by_role("button", name="Imprimir o guardar PDF", exact=True)
        page.evaluate("window.print = () => { window.__informeImpreso = true; }")
        print_button.click()
        assert page.evaluate("window.__informeImpreso")
        page.emulate_media(media="print")
        expect(print_button).to_be_hidden()
        expect(excel_button).to_be_hidden()
        expect(page.get_by_role("navigation", name="Navegación principal")).to_be_hidden()
        expect(table).to_be_visible()
        assert page.pdf().startswith(b"%PDF-")
        page.emulate_media(media="screen")
        page.get_by_role("link", name="Volver al POA", exact=False).click()
        expect(page.get_by_role("heading", name="POA 2312", exact=True)).to_be_visible()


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
    with etapa_chromium("comprobar la unidad y el valor de la variación"):
        variation = page.get_by_role("article").filter(has=page.get_by_role("heading", name="Variación", exact=True))
        expect(variation.get_by_role("heading", name="Variación", exact=True)).to_be_visible()
        result_text = variation.locator(".measurement-result").inner_text()
        assert re.search(r"Variación\s*25\s*%\s*·\s*Meta\s*20\s*%", result_text), repr(result_text)
        expect(variation.locator(".measurement-recorded")).to_have_text("Valor registrado 50 unidad")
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
        browser.close()
    print(f"Chromium: guardado, recarga y vista de 390 px en {args.modulo.upper()}.")


if __name__ == "__main__":
    main()
