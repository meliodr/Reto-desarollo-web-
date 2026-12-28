"""Crea una sola vez un POA de práctica en la demo local, sin publicar ni cerrar."""
from playwright.sync_api import expect, sync_playwright
from f0_interfaz import WEB, A, comprobar_rol, sesion
from f0_smoke import AREA_1

ANIO = 2412


def preparar(page):
    with page.expect_response(sesion) as identidad, page.expect_response(
        lambda r: r.url == WEB + '/api/v1/poas' and r.request.method == 'GET'
    ) as consulta:
        page.goto(WEB + '/poas')
    comprobar_rol(identidad.value, A, 'AnalistaPlanificacion')
    if not consulta.value.ok:
        raise RuntimeError('No se pudo comprobar si ya existe el POA.')
    existentes = [p for p in consulta.value.json() if p['anio'] == ANIO]
    if not existentes:
        page.get_by_role('button', name='Crear POA', exact=True).click()
        page.get_by_label('Año del POA').fill(str(ANIO))
        page.get_by_label('Dependencia', exact=True).select_option(AREA_1)
        page.get_by_role('button', name='Guardar POA', exact=True).click()
    enlace = page.get_by_role('link', name=str(ANIO), exact=True)
    expect(enlace).to_have_count(1)
    page.reload()
    expect(enlace).to_be_visible()
    print('POA 2412 disponible. Se conservaron los registros anteriores.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=False)
        page = browser.new_page()
        page.goto(WEB)
        input('Entra como analista en la demo local aislada de Instituto Horizonte. '
              'Pulsa Enter para preparar el POA 2412 si falta. ')
        preparar(page)
        input('Puedes practicar en esta ventana. Pulsa Enter para cerrar el navegador. ')
        browser.close()
