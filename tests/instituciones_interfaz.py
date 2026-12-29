"""RF-004 a RF-008. Recorrido con tres cuentas reales del entorno desechable."""
import json
import os
import sys
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
from f0_interfaz import WEB, entrar_como, cambiar_institucion
from acceso_aprobacion_srs import MIEMBROS, cambiar, solicitud as solicitud_acceso, sujeto
from f2_f3_avance import requests


def registrar_institucion(page):
    destino = '00000000-0000-4000-8000-000000000004'
    panel = page.locator('section[aria-labelledby="suscripcion-titulo"]')
    panel.locator('select[name=institucion]').select_option(value=destino)
    panel.locator('[name=activa]').check()
    panel.locator('[name=poa]').check()
    panel.locator('[name=desde]').fill('2020-01-01')
    panel.locator('[name=hasta]').fill('2099-12-31')
    panel.locator('[name=motivo]').fill('Alta de prueba con POA')
    panel.get_by_role('button', name='Registrar institución').click()
    expect(page.get_by_text('Alta registrada: Instituto Costa.', exact=False)).to_be_visible()
    expect(panel.locator('select[name=institucion]')).not_to_contain_text('Instituto Costa')
    cambiar_institucion(page, destino, 'SuperAdministrador')
    page.goto(WEB + '/gestion-institucional')
    expect(panel).to_contain_text('Instituto Costa · Vigente')
    expect(panel.locator('[name=poa]')).to_be_checked()
    expect(panel.locator('[name=pei]')).not_to_be_checked()
    expect(panel.locator('[name=hasta]')).to_have_value('2099-12-31')
    panel.locator('[name=suspendida]').check()
    panel.locator('[name=motivo]').fill('Suspensión de prueba')
    panel.get_by_role('button', name='Guardar configuración').click()
    expect(panel).to_contain_text('Instituto Costa · Sin vigencia')
    panel.locator('[name=suspendida]').uncheck()
    panel.locator('[name=motivo]').fill('Renovación de prueba')
    panel.get_by_role('button', name='Guardar configuración').click()
    expect(panel).to_contain_text('Instituto Costa · Vigente')
    expect(panel).to_contain_text('Renovación de prueba')



def comprobar(browser, api):
    def elena():
        return next(m for m in api('02', MIEMBROS, 200)[0] if m['sujeto'] == sujeto(16))

    original = elena()
    assert not original['activa']
    codigo = 'material_' + uuid4().hex[:8]
    motivo = 'Reactivación ' + codigo
    for cuenta, rol in [('analista','AnalistaPlanificacion'), ('admin','AdministradorInstitucional'), ('director-plan','DirectorPlanificacion'),
                        ('super','SuperAdministrador')]:
        page = browser.new_page(viewport={'width':390,'height':844})
        entrar_como(page, os.environ['SISPLAN_F0_PASSWORD'], os.environ['SISPLAN_F0_TOTP_SEED'], cuenta, rol)
        if cuenta != 'super':
            page.goto(WEB + '/ventanas-formulacion')
            ventana = page.get_by_role('region', name='Propuestas de ventanas').locator('li').filter(has_text='POA · 2501–2501')
            if cuenta == 'analista':
                page.goto(WEB + '/poas/informe')
                filtros = page.get_by_role('button', name='Más filtros')
                expect(filtros).to_have_attribute('type', 'button')
                filtros.press('Enter')
                expect(filtros).to_have_attribute('aria-expanded', 'true')
                page.keyboard.press('Tab')
                estado = page.locator('#informe-estado')
                expect(estado).to_be_focused()
                estado.select_option('pendiente')
                filtros.press('Space')
                expect(estado).to_be_hidden()
                expect(filtros).to_be_focused()
                filtros.click()
                expect(estado).to_have_value('pendiente')
                page.get_by_role('button', name='Limpiar filtros').click()
                expect(estado).to_have_value('')
                page.goto(WEB + '/ventanas-formulacion')
                proponer = page.get_by_role('button', name='Proponer ventana')
                # press envía teclas incluso si la consulta inicial mantiene el botón deshabilitado.
                expect(proponer).to_be_enabled()
                page.get_by_label('Año inicial').fill('2501')
                page.get_by_label('Año final').fill('2500')
                proponer.press('Enter')
                expect(page.get_by_role('alert')).to_contain_text('año final')
                assert page.locator('#ventana-inicio').bounding_box()['width'] >= 105
                page.get_by_label('Año final').fill('2501')
                page.get_by_role('button', name='Proponer ventana').click()
                expect(ventana).to_contain_text('Pendiente')
                page.close()
                continue
            if cuenta == 'admin':
                ventana.get_by_label('Comentario institucional').fill('Calendario revisado')
                ventana.get_by_role('button', name='Guardar comentario').click()
                expect(ventana).to_contain_text('Comentario: Calendario revisado')
            else:
                expect(ventana).to_contain_text('Comentario: Calendario revisado')
                ventana.get_by_role('button', name='Autorizar').click()
                expect(ventana).to_contain_text('Autorizada')
                page.reload()
                expect(ventana).to_contain_text('Autorizada')
        if cuenta == 'admin':
            page.goto(WEB + '/accesos')
            expect(page.locator('#cuenta')).to_be_visible()
            for ancho in (320, 375, 390):
                page.set_viewport_size({'width': ancho, 'height': 844})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
            page.locator('app-directorio summary').click()
            buscador = page.locator('app-directorio input')
            buscador.focus()
            assert buscador.evaluate('e => e.offsetHeight >= 44 && parseFloat(getComputedStyle(e).borderRadius) > 0')
            buscador.fill('sin coincidencias ' * 30)
            expect(page.locator('app-directorio li')).to_have_text('No hay personas que coincidan con la consulta.')
            buscador.fill('')
            page.locator('app-directorio summary').press('Space')
            expect(buscador).to_be_hidden()
            page.locator('app-directorio summary').press('Enter')
            expect(buscador).to_have_value('')
            page.locator('app-directorio input').fill('Rosa')
            expect(page.locator('app-directorio li')).to_have_count(1)
            expect(page.locator('app-directorio li')).to_contain_text('Rosa Díaz')
            expect(page.locator('#cuenta')).not_to_contain_text('30000000-0000-4000-8000-000000000002')
            page.get_by_role('button', name='Siguiente', exact=True).click()
            expect(page.get_by_text('Página 2', exact=True)).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
            page.locator('app-directorio input').fill('Elena')
            page.get_by_role('button', name='Gestionar acceso de Elena Díaz').click()
            expect(page.locator('#cuenta')).to_be_focused()
            expect(page.locator('#operacion')).to_have_value('reactivar')
            page.locator('#motivo').fill(motivo)
            page.get_by_role('button', name='Enviar a aprobación').click()
            expect(page.locator('.lista-solicitudes li').filter(has_text=motivo)).to_contain_text('pendiente')
        if cuenta == 'super':
            page.goto(WEB + '/accesos')
            solicitud = page.locator('.lista-solicitudes li').filter(has_text=motivo)
            expect(solicitud).to_contain_text('Elena Díaz')
            solicitud.get_by_label('Observación de la decisión').fill('Vínculo vigente')
            solicitud.get_by_role('button', name='Aprobar y aplicar').click()
            expect(solicitud).to_contain_text('aprobada')
            page.reload()
            expect(solicitud).to_contain_text('Vínculo vigente')
            assert elena() == dict(original, activa=True)
            # El ensayo del POA parte de un único responsable activo en esta área.
            cambiar(api, solicitud_acceso(16, 'deshabilitar'))
            assert elena() == original
        page.goto(WEB + '/gestion-institucional')
        fila = page.locator('section[aria-labelledby="historia-titulo"] li').filter(has_text=codigo)
        if cuenta == 'admin':
            page.locator('select[name=tipo]').select_option('insumo')
            page.locator('input[name=codigo]').fill(codigo)
            page.locator('input[name=nombre]').fill('Material de ensayo')
            page.locator('textarea[name=motivo]').fill('Propuesta para revisión de disponibilidad')
            page.get_by_role('button', name='Enviar a consulta').click()
            expect(fila).to_contain_text('pendiente')
        else:
            if cuenta == 'super':
                expect(page.locator('select[name=institucion]')).to_be_visible()
            fila.get_by_label('Comentario').fill('Revisión de disponibilidad completada')
            fila.get_by_role('button', name='Registrar consulta' if cuenta=='director-plan' else 'Aprobar y aplicar').click()
            expect(fila).to_contain_text('consultada' if cuenta=='director-plan' else 'aprobada')
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        if cuenta == 'super':
            alta = page.locator('summary').filter(has_text='Crear genéricamente')
            expect(alta).to_be_visible()
            assert alta.evaluate('(el) => el.getBoundingClientRect().height >= 44')
            alta.press('Enter')
            expect(page.locator('[name=nombreNuevo]')).to_be_visible()
            page.locator('[name=nombreNuevo]').fill('Zona de prueba móvil')
            page.locator('[name=administrador]').select_option(index=1)
            page.locator('[name=areasIniciales]').fill('Programación\nFinanzas')
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
            page.get_by_role('button', name='Crear institución con estas áreas').click()
            expect(page.get_by_role('status').filter(has_text='Institución creada: Zona de prueba móvil')).to_be_visible()
            registrar_institucion(page)
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        page.close()
    print('RF-004 a RF-008 en Chromium a 390 px. Alta, suspensión, renovación, directorio, reactivación aprobada y tres etapas de catálogo.')


if __name__ == '__main__':
    assert os.environ.get('SISPLAN_CI_DESECHABLE') == '1'
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            tokens = json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
            comprobar(browser, requests('http://127.0.0.1:5080/api/v1', tokens))
        finally:
            browser.close()
