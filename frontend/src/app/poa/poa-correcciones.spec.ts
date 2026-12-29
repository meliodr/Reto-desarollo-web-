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

it('retira solo la solicitud habilitada y conserva el expediente si cambia la decisión', () => {
  const { fixture, component, http } = montar('ResponsableArea');
  const url = component.url();
  const inicio = { expediente:'x', paso:1, accion:'solicitar', detalle:'Acta', sujeto:'s', fecha:'2026-12-01' };
  const revision = {...inicio, paso:2, accion:'remitir', sujeto:'d', puedeRetirar:true};
  component.consultar();
  http.expectOne(url).flush([inicio, revision]);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const form = root.querySelector('form')!;
  expect(root.querySelectorAll('form')).toHaveLength(1);
  expect(form.textContent).toContain('Retirar solicitud de corrección');
  const confirmar = vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  enviar(form,'   ');
  expect(confirmar).not.toHaveBeenCalled();
  enviar(form,'Mantener el acta');
  http.expectNone(url);
  enviar(form,'Mantener el acta');
  enviar(form,'Mantener el acta');
  const req = http.expectOne(url);
  expect(req.request.body).toEqual({expediente:'x',accion:'retirar',detalle:'Mantener el acta'});
  req.flush({title:'Ya se decidió'},{status:409,statusText:'Conflicto'});
  fixture.detectChanges();
  expect(root.querySelector('[role=alert]')?.textContent).toContain('Ya se decidió');
  expect(component.eventos()).toEqual([inicio, revision]);
  confirmar.mockRestore();
  http.verify();
});

it('mantiene la retirada tras el cierre y la desactiva al leer el acto terminal', () => {
  const { fixture, component, http } = montar('ResponsableArea', true);
  const url = component.url();
  const inicio = { expediente:'x', paso:1, accion:'solicitar', detalle:'Acta', sujeto:'s', fecha:'2026-12-01' };
  component.consultar();
  http.expectOne(url).flush([{...inicio, puedeRetirar:true}]);
  fixture.detectChanges();
  const confirmar = vi.spyOn(window,'confirm').mockReturnValue(true);
  const formulario = fixture.nativeElement.querySelector('form') as HTMLFormElement;
  const boton = formulario.querySelector('button')!;
  boton.focus();
  const teniaFoco = document.activeElement === boton;
  enviar(formulario,'Sin cambios');
  fixture.detectChanges();
  expect(boton.getAttribute('aria-disabled')).toBe('true');
  expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('Retirando');
  confirmar.mockRestore();
  http.expectOne(url).flush({});
  http.expectOne(url).flush([inicio, {...inicio, paso:2, accion:'retirar'}]);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('Solicitud de corrección retirada.');
  if (teniaFoco) expect(document.activeElement).toBe(fixture.nativeElement.querySelector('summary'));
  expect(fixture.nativeElement.textContent).toContain('Solicitud retirada');
  expect(fixture.nativeElement.querySelector('form')).toBeNull();
  http.verify();
});

it('conserva la captura y exige consultar antes de repetir un envío incierto', () => {
  const { fixture, component, http } = montar('ResponsableArea');
  const url = component.url();
  component.consultar();
  http.expectOne(url).flush([]);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const form = root.querySelector('form')!;
  const valor = form.querySelector<HTMLInputElement>('input[name="valor"]')!;
  valor.value = 'Acta revisada';
  enviar(form, 'Corregir la referencia');
  http.expectOne(url).error(new ProgressEvent('error'));
  fixture.detectChanges();
  expect(root.querySelector('[role=alert]')?.textContent).toContain('No pudimos confirmar el envío');
  expect(form.querySelector('button')?.getAttribute('aria-disabled')).toBe('true');
  expect(valor.value).toBe('Acta revisada');
  enviar(form, 'Corregir la referencia');
  http.expectNone(url);
  const consultar = Array.from(root.querySelectorAll('button')).find(b => b.textContent?.includes('Volver a consultar'))!;
  consultar.click();
  const req = http.expectOne(url);
  expect(req.request.method).toBe('GET');
  req.flush([]);
  fixture.detectChanges();
  expect(valor.value).toBe('Acta revisada');
  expect(form.querySelector('button')?.getAttribute('aria-disabled')).toBeNull();
  http.verify();
});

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
