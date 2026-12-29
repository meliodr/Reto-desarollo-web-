"""Crea una sola vez un POA de práctica en la demo local, sin publicar ni cerrar."""
from playwright.sync_api import expect, sync_playwright
from f0_interfaz import WEB, A, comprobar_rol, sesion
from f0_smoke import AREA_1

ANIO = 2412


def preparar(page):
    with page.expect_response(sesion) as identidad:
        page.goto(WEB + '/poas')
    # Comprobar de nuevo la sesión con el mismo GET local antes de una posible escritura.
    if not identidad.value.ok:
        raise RuntimeError('No se pudo comprobar la sesión de la demo.')
    activa = page.request.fetch(identidad.value.request, max_redirects=0)
    comprobar_rol(activa, A, 'AnalistaPlanificacion')
    activa.dispose()
    # La lista completa y el estado vacío se excluyen entre sí. No escribir ante un fallo de carga.
    tabla = page.get_by_role('table', name='Planes operativos registrados')
    vacio = page.get_by_text('Aún no hay planes operativos registrados.', exact=True)
    expect(tabla.or_(vacio)).to_be_visible()
    enlace = tabla.get_by_role('link', name=str(ANIO), exact=True)
    if enlace.count() == 0:
        crear = page.get_by_role('button', name='Crear POA', exact=True)
        expect(crear).to_be_enabled()
        crear.click()
        page.get_by_label('Año del POA').fill(str(ANIO))
        page.get_by_label('Dependencia', exact=True).select_option(AREA_1)
        page.get_by_role('button', name='Guardar POA', exact=True).click()
    expect(enlace).to_have_count(1)
    page.reload()
    expect(enlace).to_have_count(1)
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
