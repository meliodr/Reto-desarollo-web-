import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { HistorialProducto, PoaHistorial } from './poa-historial';

const autor = { emisor: 'kc', sujeto: 'responsable' };
const datos: HistorialProducto = {
  productoId: 'b', producto: 'Mesa de ayuda',
  ejecucion: {
    periodos: [{
      periodo: '2318-05-01', actividadId: 'b1', actividad: 'Atender solicitudes', unidad: 'unidad', regla: 'acumulativa',
      versionPoa: 1, versionProducto: 1, programado: 1, declarado: 1, verificado: 0, situacion: 'completada', verificacion: 'sin_evidencia',
      explicacion: { resultado: 'Solicitudes de mayo atendidas', desviacion: null, consecuencia: null, accionCorrectiva: null },
      evidencias: [], autor, registradaEn: '2026-12-14T10:00:00+00:00',
    }],
    evaluaciones: [],
  },
  planificacion: {
    versiones: [{ id: 'v1', numero: 1, nombre: 'Mesa de ayuda', aprobadaEn: '2026-12-01T10:00:00+00:00', autor, versionesPoa: [1] },
      { id: 'v2', numero: 2, nombre: 'Mesa de ayuda', aprobadaEn: '2026-12-02T10:00:00+00:00', autor, versionesPoa: [3] }],
    diferencias: [{ desde: 1, hasta: 2, fecha: '2026-12-02T10:00:00+00:00', autor, cambios: [
      { actividadId: 'b1', actividad: 'Atender solicitudes', cambio: 'modificada', campos: [{ campo: 'mes 5', antes: '1', despues: '3' }] },
      { actividadId: 'b2', actividad: 'Encuesta de satisfacción', cambio: 'excluida' }] }],
    decisiones: [{ expediente: 'modificacion', id: 'm1', estado: 'aplicada', motivo: 'Base de conocimiento', solicitante: autor,
      presentadaEn: '2026-12-01T12:00:00+00:00', decisiones: [{ estado: 'aplicada', motivo: 'Conforme', fecha: '2026-12-02T10:00:00+00:00' }] }],
  },
};

it('consulta el historial al pedirlo y separa ejecución y planificación', () => {
  TestBed.configureTestingModule({ imports: [PoaHistorial], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PoaHistorial);
  fixture.componentRef.setInput('url', '/api/v1/poas/x');
  fixture.componentRef.setInput('productoId', 'b');
  fixture.componentRef.setInput('producto', 'Mesa de ayuda');
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  const el = fixture.nativeElement as HTMLElement;
  http.expectNone('/api/v1/poas/x/productos/b/historial');
  (el.querySelector('button') as HTMLButtonElement).click();
  http.expectOne('/api/v1/poas/x/productos/b/historial').flush(datos);
  fixture.detectChanges();
  const texto = (el.textContent ?? '').replace(/\s+/g, ' ');
  expect(texto).toContain('2318-05 · Atender solicitudes');
  expect(texto).toContain('(versión 1)');
  expect(texto).toContain('Meta alcanzada · sin evidencia');
  expect(texto).toContain('Atender solicitudes · modificada');
  expect(texto).toContain('Versión 1 → versión 2');
  expect(texto).toContain('mes 5 · Antes');
  expect(texto).toContain('mes 5 · Después');
  expect(el.querySelector('[aria-label="Cambios entre versiones 1 y 2"]')).not.toBeNull();
  expect(texto).toContain('Encuesta de satisfacción · excluida');
  expect(texto).toContain('Versión 2 · 2026-12-02 · responsable · POA oficial 3');
  expect(texto).toContain('Modificación · aplicada · Base de conocimiento');
  expect(texto.indexOf('Historial de ejecución')).toBeLessThan(texto.indexOf('Historial de planificación'));
  http.verify();
});

it('informa si no se pudo consultar', () => {
  TestBed.configureTestingModule({ imports: [PoaHistorial], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PoaHistorial);
  fixture.componentRef.setInput('url', '/api/v1/poas/x');
  fixture.componentRef.setInput('productoId', 'b');
  fixture.componentRef.setInput('producto', 'Mesa de ayuda');
  fixture.detectChanges();
  fixture.componentInstance.cargar();
  TestBed.inject(HttpTestingController).expectOne('/api/v1/poas/x/productos/b/historial').flush(null, { status: 404, statusText: 'No' });
  fixture.detectChanges();
  expect((fixture.nativeElement as HTMLElement).querySelector('[role=alert]')?.textContent).toContain('No se pudo consultar el historial');
});
