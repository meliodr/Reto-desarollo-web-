import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CalendarioAgenda, diasDelMes, iso } from './calendario-agenda';

describe('agenda del calendario', () => {
  it('arma semanas completas de lunes a domingo', () => {
    const dias = diasDelMes(2026, 11);
    expect(iso(dias[0])).toBe('2026-11-30');
    expect(iso(dias[dias.length - 1])).toBe('2027-01-03');
    expect(dias.length % 7).toBe(0);
  });

  it('consulta el rango visible, muestra los eventos y filtra por tipo y día', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 10));
    TestBed.configureTestingModule({
      imports: [CalendarioAgenda],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(CalendarioAgenda);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne(
      (r) =>
        r.url === '/api/v1/calendario/eventos' &&
        r.params.get('desde') === '2026-11-30' &&
        r.params.get('hasta') === '2027-01-03',
    );
    req.flush([
      {
        id: 'sol',
        tipo: 'solicitudes',
        titulo: 'Ventana de solicitudes · T4 2026',
        detalle: null,
        inicio: '2026-12-01',
        fin: '2026-12-10',
        ruta: '/calendario',
      },
      {
        id: 'act',
        tipo: 'vencimiento',
        titulo: 'Vence: Migrar correo',
        detalle: 'POA 2026',
        inicio: '2026-12-31',
        fin: null,
        ruta: '/poas/p/ejecucion',
      },
    ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#mes-titulo')?.textContent).toContain('diciembre 2026');
    expect(el.querySelectorAll('.evento')).toHaveLength(2);
    const filas = el.querySelectorAll('.dias[role="row"]');
    expect(filas).toHaveLength(5);
    filas.forEach((fila) => expect(fila.querySelectorAll('[role="gridcell"]')).toHaveLength(7));
    const actual = el.querySelector<HTMLButtonElement>('.dia[aria-current="date"]')!;
    expect(actual.tabIndex).toBe(0);
    actual.focus();
    for (const [key, fecha] of [
      ['ArrowRight', '17'],
      ['ArrowDown', '24'],
      ['Home', '21'],
      ['End', '27'],
    ]) {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
      expect(document.activeElement?.querySelector('.numero')?.textContent).toBe(fecha);
      expect(el.querySelectorAll('.dia[tabindex="0"]')).toHaveLength(1);
    }
    // La ventana se dibuja en cada día que abarca.
    expect(el.querySelectorAll('.evento-mini[data-tipo="solicitudes"]')).toHaveLength(10);

    const filtro = [...el.querySelectorAll<HTMLButtonElement>('.tipo')].find((b) =>
      b.textContent?.includes('Vencimientos'),
    )!;
    filtro.click();
    fixture.detectChanges();
    expect(filtro.getAttribute('aria-pressed')).toBe('false');
    expect(el.textContent).not.toContain('Vence: Migrar correo');

    const dia = [...el.querySelectorAll<HTMLButtonElement>('.dia')].find((b) =>
      b.getAttribute('aria-label')?.startsWith('viernes 11'),
    )!;
    dia.click();
    fixture.detectChanges();
    expect(dia.parentElement?.getAttribute('aria-selected')).toBe('true');
    expect(dia.tabIndex).toBe(0);
    expect(el.textContent).toContain('No hay eventos este día.');
    http.verify();
    vi.useRealTimers();
  });
});
