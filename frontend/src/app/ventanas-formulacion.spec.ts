import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from './auth/session';
import { VentanasFormulacionPage } from './ventanas-formulacion';

describe('VentanasFormulacionPage', () => {
  it('permite proponer desde UI y refleja la ventana guardada por API', () => {
    TestBed.configureTestingModule({
      imports: [VentanasFormulacionPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(Session).active.set({
      id: 'inst',
      nombre: 'Institución',
      rol: 'AnalistaPlanificacion',
      dependenciaId: null,
      modulos: { pei: true, poa: true },
    });
    const fixture = TestBed.createComponent(VentanasFormulacionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/v1/ventanas-formulacion').flush([]);
    fixture.componentInstance.inicio = 2500;
    fixture.componentInstance.fin = 2500;
    fixture.componentInstance.proponer();
    const post = http.expectOne('/api/v1/ventanas-formulacion');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ tipo: 'poa', anioInicio: 2500, anioFin: 2500 });
    post.flush({
      id: 'v1',
      tipo: 'poa',
      anioInicio: 2500,
      anioFin: 2500,
      estado: 'propuesta',
      comentario: null,
    });
    expect(fixture.componentInstance.windows()[0].id).toBe('v1');
    http.verify();
  });
});

const url = '/api/v1/ventanas-formulacion';
function preparar() {
  TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(Session).active.set({id: 'a', nombre: 'Centro', rol: 'AnalistaPlanificacion',
    dependenciaId: null, modulos: {pei: true, poa: true}});
  const f = TestBed.createComponent(VentanasFormulacionPage);
  f.detectChanges();
  http.expectOne(url).flush([]);
  return { f, c: f.componentInstance, http };
}

it('explica el intervalo inválido y una propuesta PEI en curso solo se envía una vez', () => {
  const {f, c, http} = preparar();
  c.tipo = 'pei'; c.inicio = 2501; c.fin = 2500;
  c.proponer(); f.detectChanges();
  expect(f.nativeElement.querySelector('[role=alert]')?.textContent).toContain('año final');
  http.expectNone(url);
  c.fin = 2503;
  c.proponer(); c.proponer(); f.detectChanges();
  expect(f.nativeElement.textContent).toContain('Enviando propuesta');
  const req = http.expectOne(url);
  expect(req.request.body).toEqual({tipo: 'pei', anioInicio: 2501, anioFin: 2503});
  req.flush({...req.request.body, id: '1', estado: 'propuesta'});
  f.detectChanges();
  expect(f.nativeElement.textContent).toContain('Pendiente');
  http.verify();
});

it('consulta el estado tras una desconexión y nunca reenvía automáticamente', () => {
  const {f, c, http} = preparar();
  c.proponer();
  const req = http.expectOne(url);
  req.error(new ProgressEvent('error')); f.detectChanges();
  expect(f.nativeElement.textContent).toContain('No pudimos confirmar el envío');
  c.proponer();
  http.expectOne({url, method: 'GET'}).flush([{...req.request.body, id:'2', estado:'propuesta'}]);
  expect(c.windows()).toHaveLength(1);
  http.verify();
});

it('vuelve al intervalo sin enviar y lo descarta solo a petición de la persona', () => {
  const {f, c, http} = preparar();
  c.tipo = 'pei'; c.inicio = 2501; c.fin = 2503;
  f.destroy();
  const vuelta = TestBed.createComponent(VentanasFormulacionPage);
  http.expectOne({url, method:'GET'}).flush([]);
  expect(vuelta.componentInstance.fin).toBe(2503);
  vuelta.componentInstance.descartar();
  vuelta.destroy();
  const limpio = TestBed.createComponent(VentanasFormulacionPage);
  http.expectOne({url, method:'GET'}).flush([]);
  expect(limpio.componentInstance.tipo).toBe('poa');
  http.verify();
});
