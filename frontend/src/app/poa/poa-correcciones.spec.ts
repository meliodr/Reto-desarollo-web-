import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '../auth/session';
import { PoaCorrecciones } from './poa-correcciones';

function montar(rol: string, cerrado = false) {
  TestBed.configureTestingModule({ imports: [PoaCorrecciones], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const session = TestBed.inject(Session);
  session.active.set({ id: 'i', nombre: 'Institución', rol, dependenciaId: null, modulos: { pei: true, poa: true } });
  const fixture = TestBed.createComponent(PoaCorrecciones);
  fixture.componentRef.setInput('url', '/api/v1/poas/p/ejecucion/evidencias/e/correcciones');
  fixture.componentRef.setInput('cerrado', cerrado);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, http: TestBed.inject(HttpTestingController) };
}

function enviar(form: HTMLFormElement, detalle: string) {
  (form.elements.namedItem('detalle') as HTMLTextAreaElement).value = detalle;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

it('solicita referencia o tipo con valor explícito aun si el formulario tiene explicación', () => {
  const { fixture, component, http } = montar('ResponsableArea');
  component.consultar();
  http.expectOne('/api/v1/poas/p/ejecucion/evidencias/e/correcciones').flush([]);
  fixture.detectChanges();
  const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
  (form.elements.namedItem('campo') as HTMLSelectElement).value = 'tipo';
  (form.elements.namedItem('valor') as HTMLInputElement).value = 'acta';
  enviar(form, 'El soporte no corresponde.');
  const req = http.expectOne('/api/v1/poas/p/ejecucion/evidencias/e/correcciones');
  expect(req.request.body).toEqual({ expediente: null, accion: 'solicitar', detalle: 'El soporte no corresponde.', campo: 'tipo', valor: 'acta' });
  req.flush({});
  http.expectOne('/api/v1/poas/p/ejecucion/evidencias/e/correcciones').flush([]);
  http.verify();
});

it('permite completar la corrección autorizada tras el cierre y repite el campo/valor congelados', () => {
  const { fixture, component, http } = montar('ResponsableArea', true);
  component.consultar();
  http.expectOne('/api/v1/poas/p/ejecucion/evidencias/e/correcciones').flush([
    { expediente: 'x', paso: 1, accion: 'solicitar', detalle: 'Solicitud', sujeto: 's', fecha: '2026-12-01', campo: 'referencia', valor: 'Acta 9' },
    { expediente: 'x', paso: 2, accion: 'remitir', detalle: 'Remitida', sujeto: 'd', fecha: '2026-12-02', campo: 'referencia', valor: 'Acta 9' },
    { expediente: 'x', paso: 3, accion: 'autorizar', detalle: 'Autorizada', sujeto: 'p', fecha: '2026-12-03', campo: 'referencia', valor: 'Acta 9' },
  ]);
  fixture.detectChanges();
  const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
  enviar(form, 'Aplicación autorizada.');
  const req = http.expectOne('/api/v1/poas/p/ejecucion/evidencias/e/correcciones');
  expect(req.request.body).toEqual({ expediente: 'x', accion: 'corregir', detalle: 'Aplicación autorizada.', campo: 'referencia', valor: 'Acta 9' });
  req.flush({});
  http.expectOne('/api/v1/poas/p/ejecucion/evidencias/e/correcciones').flush([]);
  http.verify();
});
