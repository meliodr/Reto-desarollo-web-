import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { Session } from '../auth/session';
import { ContextoEvaluacionFinal, PeiEvaluacionFinal } from './pei-evaluacion-final';

beforeEach(() => sessionStorage.clear());
afterEach(() => sessionStorage.clear());
const contexto = (): ContextoEvaluacionFinal => ({
  plan: {peiId:'p1',versionId:'v1',nombre:'PEI concluido',numero:1,fin:'2023-12-31',concluido:true,ultimaPublicada:true},
  objetivos: [{id:'o1',codigo:'OE-01',nombre:'Mejorar los servicios',indicadores:[{id:'i1',nombre:'Atenciones',unidad:'unidad',meta:100,
    medicion:{id:'m1',fin:'2023-12-31',valor:75,cumple:false,evidenciaUrl:'https://example.org/acta',revisionFicha:1}}],riesgos:[]}],
  puedeRegistrar:true,evaluacion:null,
});
const propuesta = () => ({resultadosFinales:'Se alcanzó parte de la meta.',riesgos:'Riesgos en seguimiento.',leccionesAprendidas:'Ajustar la capacidad disponible.',
  objetivos:[{id:'o1',estado:'pendiente',balance:'Requiere continuidad.'}]});
function montar(data = contexto()) {
  const params = new BehaviorSubject(convertToParamMap({id:'p1',versionId:'v1'}));
  TestBed.configureTestingModule({imports:[PeiEvaluacionFinal],providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{paramMap:params,snapshot:{paramMap:params.value}}}]});
  const session = TestBed.inject(Session);
  session.active.set({id:'inst',nombre:'Institución',rol:'AnalistaPlanificacion',dependenciaId:null,modulos:{pei:true,poa:false}});
  vi.spyOn(session,'draftScope').mockReturnValue(['issuer','analista','inst']);
  const fixture = TestBed.createComponent(PeiEvaluacionFinal), http = TestBed.inject(HttpTestingController);
  fixture.detectChanges(); http.expectOne('/api/v1/pei-versiones/v1/evaluacion-final').flush(data); fixture.detectChanges();
  return {fixture,http,c:fixture.componentInstance,session};
}

it('conserva una propuesta rechazada por estado y la recupera sin presentarla al recargar', () => {
  const primero = montar(); primero.c.form = propuesta(); primero.c.recordar(); primero.c.guardar();
  const request = primero.http.expectOne('/api/v1/pei-versiones/v1/evaluacion-final');
  expect(request.request.method).toBe('POST'); expect(request.request.body.objetivos[0].estado).toBe('pendiente');
  request.flush({title:'La versión publicada cambió.'},{status:409,statusText:'Conflict'});
  expect(primero.c.message()).toBe(''); expect(primero.c.form.leccionesAprendidas).toBe('Ajustar la capacidad disponible.');
  primero.fixture.destroy(); TestBed.resetTestingModule();
  const {c,http,fixture} = montar();
  expect(c.form).toEqual(propuesta()); expect(c.local?.mensaje()).toContain('Aún no se ha enviado');
  expect(fixture.nativeElement.textContent).toContain('75');
  http.expectNone(r => r.method === 'POST'); http.verify();
});

it('muestra el contexto conservado de la evaluación y ofrece solo consulta después del registro', () => {
  const data = contexto(); const original = structuredClone(data.objetivos);
  data.objetivos[0].nombre = 'Nombre posterior'; data.puedeRegistrar = false;
  data.evaluacion = {id:'e1',versionId:'v1',fecha:'2026-12-15T10:00:00Z',sujeto:'director',emisor:'issuer',datos:{...propuesta(),contexto:original}};
  const {c,http,fixture} = montar(data); const view: HTMLElement = fixture.nativeElement;
  expect(view.textContent).toContain('Mejorar los servicios'); expect(view.textContent).not.toContain('Nombre posterior');
  expect(view.textContent).toContain('Requiere continuidad.'); expect(view.querySelector('textarea')).toBeNull();
  c.guardar(); http.expectNone(r => r.method === 'POST'); http.verify();
});

it('no permite concluir un PEI aún vigente ni revela una versión que no corresponde a la ruta', () => {
  const data = contexto(); data.plan.concluido = false; data.plan.fin = '2030-12-31'; data.puedeRegistrar = false;
  const {c,http,fixture} = montar(data);
  expect(fixture.nativeElement.textContent).toContain('se habilita al concluir la vigencia');
  c.guardar(); http.expectNone(r => r.method === 'POST');
  c.reload(); fixture.detectChanges();
  http.expectOne('/api/v1/pei-versiones/v1/evaluacion-final').flush({...data,plan:{...data.plan,peiId:'otro-plan'}});
  fixture.detectChanges(); expect(c.data()).toBeNull();
  expect(fixture.nativeElement.textContent).toContain('no corresponde');
  http.verify();
});

it('borra el contexto y cancela un registro pendiente si la sesión deja de estar autorizada', () => {
  const {c,http,session,fixture} = montar(); c.form = propuesta(); c.guardar();
  const pending = http.expectOne('/api/v1/pei-versiones/v1/evaluacion-final');
  expect(c.busy()).toBe(true);
  session.expire(); fixture.detectChanges();
  expect(pending.cancelled).toBe(true); expect(c.busy()).toBe(false); expect(c.data()).toBeNull();
  c.guardar(); http.expectNone(r => r.method === 'POST'); http.verify();
});
