"""RF-004 a RF-008. Recorrido con tres cuentas reales del entorno desechable."""
import os
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
from f0_interfaz import WEB, entrar_como


def comprobar(browser):
    codigo = 'material_' + uuid4().hex[:8]
    for cuenta, rol in [('admin','AdministradorInstitucional'), ('director-plan','DirectorPlanificacion'),
                        ('super','SuperAdministrador')]:
        page = browser.new_page(viewport={'width':390,'height':844})
        entrar_como(page, os.environ['SISPLAN_F0_PASSWORD'], os.environ['SISPLAN_F0_TOTP_SEED'], cuenta, rol)
        if cuenta == 'admin':
            page.goto(WEB + '/accesos')
            page.locator('app-directorio summary').click()
            page.locator('app-directorio input').fill('Rosa')
            expect(page.locator('app-directorio li')).to_have_count(1)
            expect(page.locator('app-directorio li')).to_contain_text('Rosa Díaz')
            expect(page.locator('#cuenta')).not_to_contain_text('30000000-0000-4000-8000-000000000002')
            page.get_by_role('button', name='Siguiente', exact=True).click()
            expect(page.get_by_text('Página 2', exact=True)).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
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
        page.close()
    print('RF-004 a RF-008 en Chromium a 390 px. Directorio, paginación, suscripción y tres etapas de catálogo.')


if __name__ == '__main__':
    assert os.environ.get('SISPLAN_CI_DESECHABLE') == '1'
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            comprobar(browser)
        finally:
            browser.close()
