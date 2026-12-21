import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { Session } from '../auth/session';
import { PoaReprogramaciones } from './poa-reprogramaciones';

it('muestra la desviación original incluso después de aplicar el traslado', () => {
  TestBed.configureTestingModule({ imports:[PoaReprogramaciones], providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Session,useValue:{active:()=>({rol:'Auditor'}),contextChanged:NEVER}}] });
  const fixture=TestBed.createComponent(PoaReprogramaciones), http=TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('planUrl','/plan');fixture.detectChanges();
  const panel:HTMLDetailsElement=fixture.nativeElement.querySelector('details');panel.open=true;panel.dispatchEvent(new Event('toggle'));
  http.expectOne('/plan/reprogramaciones').flush([{id:'solicitud',estado:'aplicada',original:2.45,reconocido:2,reservado:0,origen:'2313-03-01',destino:'2313-06-01',cantidad:0.45,decisiones:[]}]);
  fixture.detectChanges();expect(panel.textContent).toMatch(/Desviación original \(reconocido menos programado\): [-−]0[.,]45\b/);http.verify();
});

function abrirTraslado(version: string, sujeto = 'ana') {
  TestBed.configureTestingModule({imports: [PoaReprogramaciones], providers: [provideHttpClient(), provideHttpClientTesting()]});
  const sesion = TestBed.inject(Session);
  sesion.active.set({id: 'inst', nombre: 'Institución', rol: 'ResponsableArea', dependenciaId: 'area', modulos: {pei: false, poa: true}});
  vi.spyOn(sesion, 'draftScope').mockReturnValue(['kc', sujeto, 'inst']);
  const fixture = TestBed.createComponent(PoaReprogramaciones);
  const http = TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('planUrl', '/plan');
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.cargar();
  http.expectOne('/plan/programacion').flush({
    actividades: [{id: 'a', nombre: 'Atender solicitudes', productoId: 'p'}],
    productos: [{id: 'p', versionId: version, estado: 'aprobado_tecnico'}],
  });
  http.expectOne('/plan/reprogramaciones').flush([]);
  fixture.detectChanges();
  return {c, http, fixture};
}

const solicitud = {actividadId: 'a', origen: '2318-04', destino: '2318-06', cantidad: 1, motivo: 'Entrega en junio'};
const consultarSaldo = (http: HttpTestingController) => http.expectOne(
  r => r.url === '/plan/ejecucion/saldo' && r.params.get('periodo') === '2318-04-01' && r.params.get('actividadId') === 'a'
).flush({programado: 2, reconocido: 0, reservado: 0, disponible: 2});

it('recupera el traslado, vuelve a consultar saldo y espera confirmación para borrar la propuesta', () => {
  sessionStorage.clear();
  const inicial = abrirTraslado('v1');
  inicial.c.form.setValue(solicitud);
  consultarSaldo(inicial.http);
  inicial.c.solicitar();
  inicial.http.expectOne('/plan/reprogramaciones').error(new ProgressEvent('error'));
  inicial.fixture.destroy();
  TestBed.resetTestingModule();
  const {c, http} = abrirTraslado('v1');
  expect(c.form.getRawValue()).toEqual(solicitud);
  expect(c.local?.mensaje()).toContain('sin confirmación');
  c.solicitar();
  http.expectNone(r => r.method === 'POST');
  consultarSaldo(http);
  c.solicitar();
  const rechazo = http.expectOne('/plan/reprogramaciones');
  expect(rechazo.request.body.origen).toBe('2318-04-01');
  rechazo.flush({title: 'Ventana cerrada'}, {status: 409, statusText: 'Conflict'});
  expect(c.error()).toContain('Ventana cerrada');
  expect(sessionStorage.length).toBe(1);
  c.solicitar();
  http.expectOne('/plan/reprogramaciones').flush({id: 's'});
  expect(sessionStorage.length).toBe(0);
  http.expectOne('/plan/programacion').flush({productos: [], actividades: []});
  http.expectOne('/plan/reprogramaciones').flush([]);
  http.verify();
});

it('aísla las cuentas y deja en consulta el traslado si cambió la versión', () => {
  sessionStorage.clear();
  const inicial = abrirTraslado('v1');
  inicial.c.form.setValue(solicitud);
  consultarSaldo(inicial.http);
  inicial.fixture.destroy();
  TestBed.resetTestingModule();
  const otra = abrirTraslado('v1', 'bea');
  expect(otra.c.form.controls.motivo.value).toBe('');
  otra.http.verify();
  otra.fixture.destroy();
  TestBed.resetTestingModule();
  const {c, http} = abrirTraslado('v2');
  expect(c.conflicto()).toContain('cambió de versión');
  expect(c.form.getRawValue()).toEqual(solicitud);
  c.solicitar();
  http.verify();
  c.descartar();
  expect(sessionStorage.length).toBe(0);
});
