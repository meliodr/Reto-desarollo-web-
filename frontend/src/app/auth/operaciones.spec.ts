import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Operaciones, operacionesInterceptor } from './operaciones';
import { Session } from './session';

const base = '/api/v1/poas/uno/programacion';
const url = base + '/transiciones';
function iniciar() {
  TestBed.configureTestingModule({ providers: [
    provideHttpClient(withInterceptors([operacionesInterceptor])), provideHttpClientTesting(),
  ] });
  const http = TestBed.inject(HttpClient);
  const operaciones = TestBed.inject(Operaciones);
  const control = TestBed.inject(HttpTestingController);
  return {http, operaciones, control};
}

it('comparte la petición repetida mientras espera sin bloquear otra operación', () => {
  const {http, operaciones, control} = iniciar();
  const resultado = vi.fn();
  for (let i = 0; i < 2; i++) http.post(url, {accion:'aprobar'}).subscribe(resultado);
  http.post('/api/v1/poas/dos/ejecucion/cierres', {}).subscribe();
  expect(operaciones.progreso()).toEqual(['Aprobando…','Cerrando el trimestre…']);
  expect(resultado).not.toHaveBeenCalled();
  control.expectOne(url).flush({});
  control.expectOne('/api/v1/poas/dos/ejecucion/cierres').flush({});
  expect(operaciones.progreso()).toEqual([]);
  control.verify();
});

it('tras la pérdida de conexión exige relectura y revisión expresa antes de repetir', () => {
  const {http, operaciones, control} = iniciar();
  const error = vi.fn();
  const enviar = () => http.post(url, {accion:'rechazar'}).subscribe({error});
  enviar();
  control.expectOne(url).error(new ProgressEvent('error'));
  expect(operaciones.pendientes()).toHaveLength(1);
  operaciones.reconocer(operaciones.pendientes()[0]);
  enviar();
  control.expectNone(url);
  http.get('/api/v1/poas/dos').subscribe();
  control.expectOne('/api/v1/poas/dos').flush({});
  expect(operaciones.pendientes()[0].revisado).toBe(false);
  http.get(base).subscribe();
  control.expectOne(base).flush({});
  expect(operaciones.pendientes()[0].revisado).toBe(true);
  operaciones.reconocer(operaciones.pendientes()[0]);
  control.expectNone(url);
  enviar();
  control.expectOne(url).flush(null,{status:422,statusText:'Datos no válidos'});
  expect(operaciones.pendientes()).toEqual([]);
  expect(error).toHaveBeenCalledTimes(3);
  control.verify();
});

it('una sesión nueva no hereda envíos inciertos', () => {
  const {http, operaciones, control} = iniciar();
  http.post(url, {accion:'enviar'}).subscribe({error:vi.fn()});
  control.expectOne(url).flush(null,{status:503,statusText:'Servicio no disponible'});
  TestBed.inject(Session).expire();
  expect(operaciones.pendientes()).toEqual([]);
  control.verify();
});

it('la vista previa del saldo se puede volver a consultar tras un corte de red', () => {
  const {http, operaciones, control} = iniciar();
  const saldo = '/api/v1/poas/uno/continuidades/saldo-continuidad';
  http.post(saldo, {productoId:'p'}).subscribe({error: vi.fn()});
  control.expectOne(saldo).error(new ProgressEvent('error'));
  expect(operaciones.pendientes()).toEqual([]);
  http.post(saldo, {productoId:'p'}).subscribe();
  control.expectOne(saldo).flush({saldoPorActividad: []});
  control.verify();
});
