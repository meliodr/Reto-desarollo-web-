import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap, provideRouter} from '@angular/router';
import {BehaviorSubject} from 'rxjs';
import {Session} from '../auth/session';
import {PoaProgramacion} from './poa-programacion';
import {By} from '@angular/platform-browser';
import {PoaModificaciones} from './poa-modificaciones';

it('retira solo una solicitud propia confirmada y conserva la revisión ante un rechazo del servidor', async () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'retiro'}));
  TestBed.configureTestingModule({imports:[PoaProgramacion], providers:[provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{paramMap:params,snapshot:{paramMap:params.value}}}]});
  TestBed.inject(Session).active.set({id:'i',nombre:'Institución',rol:'ResponsableArea',dependenciaId:'area',modulos:{pei:false,poa:true}});
  const fixture=TestBed.createComponent(PoaProgramacion), http=TestBed.inject(HttpTestingController), url='/api/v1/poas/retiro';
  const respuesta=(estado:string,puedeRetirar:boolean)=>({
    plan:{anio:2026,estado:'borrador',dependenciaId:'area'},
    productos:[{id:'propio',nombre:'Propio',estado,puedeRetirar,versionId:null},
      {id:'ajeno',nombre:'Ajeno',estado:'en_revision_tecnica',puedeRetirar:false,versionId:null}],
    actividades:[],responsables:[],composiciones:[],historial:[],participaciones:[],involucrados:[],unidades:[],cambiosParticipacion:[],participantesVigentes:[],
  });
  const cargar=(estado:string,puedeRetirar:boolean,tag:string)=>{
    http.expectOne(url+'/programacion').flush(respuesta(estado,puedeRetirar),{headers:{ETag:tag}});
    http.match('/api/v1/organizacion').forEach(r=>r.flush({unidadesMedida:[],dependencias:[]}));
    fixture.detectChanges();
    http.match(r=>r.url===url+'/modificaciones'||r.url===url+'/descartes'||r.url===url+'/excel').forEach(r=>{if(!r.cancelled) r.flush([]);});
    fixture.detectChanges();
  };
  fixture.detectChanges(); cargar('en_revision_area',true,'"r1"'); await fixture.whenStable();
  const botones=()=>Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).filter(b=>b.textContent?.trim()==='Retirar solicitud');
  expect(botones()).toHaveLength(1);
  fixture.componentInstance.productTransition('ajeno','retirar','');
  http.expectNone(r=>r.method==='POST');
  const confirmar=vi.spyOn(window,'confirm').mockReturnValue(false);
  botones()[0].click(); http.expectNone(r=>r.method==='POST');
  confirmar.mockReturnValue(true); botones()[0].click();
  const obsoleta=http.expectOne(url+'/productos/propio/transiciones');
  expect(obsoleta.request.headers.get('If-Match')).toBe('"r1"');
  obsoleta.flush({title:'Consulta la revisión vigente.'},{status:412,statusText:'Precondition Failed'});
  fixture.detectChanges();
  expect(fixture.componentInstance.message()).toBe('');
  expect(fixture.componentInstance.data()?.productos[0].estado).toBe('en_revision_area');
  expect(botones()).toHaveLength(1);
  fixture.componentInstance.reload(); fixture.detectChanges(); cargar('en_revision_area',true,'"r2"');
  botones()[0].click();
  const retiro=http.expectOne(url+'/productos/propio/transiciones');
  expect(retiro.request.body).toEqual({accion:'retirar',motivo:''});
  expect(retiro.request.headers.get('If-Match')).toBe('"r2"');
  retiro.flush({productoId:'propio',estado:'borrador'});
  fixture.detectChanges(); cargar('borrador',false,'"r3"');
  http.match(url+'/excel').forEach(r=>{if(!r.cancelled) r.flush(null,{status:204,statusText:'No Content'});});
  fixture.detectChanges();
  expect(botones()).toHaveLength(0);
  expect(fixture.componentInstance.message()).toContain('Solicitud retirada');
  expect(fixture.componentInstance.data()?.productos[1].estado).toBe('en_revision_tecnica');
  confirmar.mockRestore(); http.verify();
});

it('RF-029 permite a Planificación reasignar una actividad del área secundaria sin mezclar responsables', async () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'multi'}));
  TestBed.configureTestingModule({imports: [PoaProgramacion], providers: [
    provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}},
  ]});
  TestBed.inject(Session).active.set({id: 'i', nombre: 'Institución', rol: 'AnalistaPlanificacion',
    dependenciaId: null, modulos: {pei: false, poa: true}});
  const f = TestBed.createComponent(PoaProgramacion);
  const http = TestBed.inject(HttpTestingController);
  const url = '/api/v1/poas/multi';
  const [norte, actual, nueva] = ['norte', 'sur1', 'sur2'].map(sujeto => ({emisor: 'kc', sujeto}));
  f.detectChanges();
  http.expectOne(url + '/programacion').flush({
    plan: {anio: 2318, multiArea: true, estado: 'publicado', dependenciaId: 'norte'},
    areasFormulacion: [{id:'norte', nombre:'Norte', responsables:[norte]}, {id:'sur', nombre:'Sur', responsables:[actual,nueva]}],
    responsables: [norte], productos: [{id:'p', nombre:'Producto sur', dependenciaId:'sur', estado:'aprobado_tecnico', versionId:'v'}],
    actividades: [{id:'a', productoId:'p', nombre:'Revisión', responsable:actual, meta:'1', unidad:'unidad',
      inicio:'2318-01-01', fin:'2318-12-31', meses:['1', ...Array(11).fill(null)], regla:'acumulativa'}],
    composiciones:[], historial:[], participaciones:[], involucrados:[], unidades:[], cambiosParticipacion:[], participantesVigentes:[],
  }, {headers:{ETag:'"r1"'}});
  http.expectOne('/api/v1/organizacion').flush({unidadesMedida:[{codigo:'unidad',nombre:'Unidad'}], dependencias:[]});
  http.expectOne(url + '/modificaciones').flush([]);
  http.expectOne(url + '/descartes').flush([]);
  f.detectChanges();
  const cambio = f.debugElement.query(By.directive(PoaModificaciones)).injector.get(PoaModificaciones);
  cambio.preparar();
  f.detectChanges();
  await f.whenStable();
  const selector: HTMLSelectElement = f.nativeElement.querySelector('#res-a');
  expect(Array.from(selector.options, o => o.text)).toEqual(['sur1', 'sur2']);
  selector.value = cambio.clave(nueva);
  selector.dispatchEvent(new Event('change'));
  cambio.justificacion = 'Reasignación dentro de la unidad sur';
  cambio.enviar();
  const peticion = http.expectOne(url + '/modificaciones');
  expect(peticion.request.method).toBe('POST');
  expect(peticion.request.body.actividades[0].responsable).toEqual(nueva);
  peticion.flush({id:'m', estado:'presentada'}, {status:201, statusText:'Created'});
});

it('conserva solo versiones técnicas vigentes y limpia la selección al cambiar de POA', () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'a'}));
  TestBed.configureTestingModule({
    imports: [PoaProgramacion],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}}],
  }).overrideComponent(PoaProgramacion, {set: {template: ''}});
  TestBed.inject(Session).active.set({id: 'institucion', nombre: 'Institución', rol: 'ResponsableArea', dependenciaId: 'area', modulos: {pei: false, poa: true}});
  const fixture = TestBed.createComponent(PoaProgramacion);
  const http = TestBed.inject(HttpTestingController);
  const component = fixture.componentInstance;
  const cargar = (id: string, productos: object[]) => {
    http.expectOne(`/api/v1/poas/${id}/programacion`).flush({
      plan: {anio: 2026, estado: 'borrador', revision: 1, inicio: '2026-01-01', fin: '2026-12-31', dependenciaId: null, multiArea: true},
      productos, actividades: [], responsables: [], composiciones: [], historial: [], participaciones: [], involucrados: [], unidades: [], cambiosParticipacion: [], participantesVigentes: [],
    }, {headers: {ETag: '"r1"'}});
    http.expectOne('/api/v1/organizacion').flush({unidadesMedida: [], dependencias: []});
    http.expectOne(`/api/v1/poas/${id}/modificaciones`).flush([]);
    http.expectOne(`/api/v1/poas/${id}/descartes`).flush([]);
  };
  const tecnico = (id: string, versionId: string) => ({id, nombre: id, estado: 'aprobado_tecnico', versionId});
  fixture.detectChanges();
  cargar('a', [tecnico('aprobado', 'v1'), {id: 'borrador', estado: 'borrador', versionId: null}]);
  component.seleccion.add('v1');
  component.seleccion.add('version-ya-no-vigente');
  component.reload(); fixture.detectChanges();
  cargar('a', [tecnico('aprobado', 'v1'), {id: 'borrador', estado: 'borrador', versionId: null}]);
  expect([...component.seleccion]).toEqual(['v1']);
  component.transition('enviar');
  const envio = http.expectOne('/api/v1/poas/a/transiciones');
  expect(envio.request.body.versiones).toEqual(['v1']);
  envio.flush({title: 'No se pudo enviar'}, {status: 409, statusText: 'Conflict'});
  params.next(convertToParamMap({id: 'b'})); fixture.detectChanges();
  cargar('b', [tecnico('otro', 'v1')]);
  expect(component.seleccion.size).toBe(0);
  http.verify();
});

it('solo ofrece editar y programar actividades en productos en borrador u observados', async () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'a'}));
  TestBed.configureTestingModule({imports: [PoaProgramacion], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}}]});
  TestBed.inject(Session).active.set({id: 'institucion', nombre: 'Institución', rol: 'AnalistaPlanificacion', dependenciaId: null, modulos: {pei: false, poa: true}});
  const fixture = TestBed.createComponent(PoaProgramacion);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const responsable = {emisor: 'kc', sujeto: 'responsable'};
  const producto = (id: string, estado: string) => ({id, nombre: id, estado, versionId: estado === 'aprobado_tecnico' ? 'v1' : null, descripcion: null, responsablePrincipal: null});
  const actividad = (id: string, productoId: string) => ({id, productoId, nombre: id, meta: '1', unidad: 'unidad', inicio: '2026-01-01', fin: '2026-12-31', responsable, meses: Array(12).fill(null), regla: 'acumulativa', indicadorOperativo: null, medioVerificacion: null, tareas: null});
  http.expectOne('/api/v1/poas/a/programacion').flush({plan: {anio: 2026, estado: 'borrador', revision: 1, inicio: '2026-01-01', fin: '2026-12-31', dependenciaId: 'area'},
    productos: [producto('Aprobado', 'aprobado_tecnico'), producto('Borrador', 'borrador')], actividades: [actividad('Actividad aprobada', 'Aprobado'), actividad('Actividad borrador', 'Borrador')],
    responsables: [responsable], composiciones: [], historial: [], participaciones: [], involucrados: [], unidades: [], cambiosParticipacion: [], participantesVigentes: []}, {headers: {ETag: '"r1"'}});
  http.expectOne('/api/v1/organizacion').flush({unidadesMedida: [], dependencias: []});
  http.expectOne('/api/v1/poas/a/modificaciones').flush([]);
  http.expectOne('/api/v1/poas/a/descartes').flush([]);
  fixture.detectChanges();
  http.expectOne('/api/v1/poas/a/excel').flush(null, {status: 204, statusText: 'No Content'});
  fixture.detectChanges(); await fixture.whenStable();
  const view: HTMLElement = fixture.nativeElement;
  expect(view.textContent).toContain('Actividad aprobada');
  expect(view.querySelector('[aria-label="Editar actividad Actividad aprobada"]')).toBeNull();
  expect(view.querySelector('[aria-label="Editar actividad Actividad borrador"]')).not.toBeNull();
  expect(view.querySelector('[aria-label="Eliminar actividad Actividad aprobada"]')).toBeNull();
  expect(view.querySelector('[aria-label="Eliminar actividad Actividad borrador"]')).not.toBeNull();
  expect(view.querySelector('[aria-label="Eliminar producto Borrador"]')).toBeNull();
  const options = Array.from(view.querySelectorAll<HTMLOptionElement>('#act-producto option')).map(o => o.value);
  expect(options).toEqual(['', 'Borrador']);
  fixture.componentInstance.activity.productoId = 'Aprobado';
  fixture.componentInstance.saveActivity();
  expect(fixture.componentInstance.error()).toContain('Solo se pueden programar actividades');
  http.expectNone(req => req.method === 'PUT' && req.url.includes('/actividades/'));
  fixture.componentInstance.productTransition('Borrador', 'remitir', '');
  const remision = http.expectOne('/api/v1/poas/a/productos/Borrador/transiciones');
  remision.flush({errors: {
    descripcion: ['Completa la descripción.'],
    responsablePrincipal: ['Asigna el responsable principal.'],
    'actividades.x.medioVerificacion': ['Indica el medio de verificación.'],
  }}, {status: 422, statusText: 'Unprocessable Entity'});
  fixture.detectChanges();
  expect(view.querySelector('[role="alert"]')?.textContent).toContain('Completa la descripción.');
  expect(view.querySelector('[role="alert"]')?.textContent).toContain('Asigna el responsable principal.');
  expect(view.querySelector('[role="alert"]')?.textContent).toContain('Indica el medio de verificación.');
  expect(fixture.componentInstance.data()?.productos.find(p => p.id === 'Borrador')?.estado).toBe('borrador');
  expect(fixture.componentInstance.message()).toBe('');
  http.verify();
});

it('recupera la ficha local, exige revisar una base cambiada y solo la elimina al confirmar el guardado', () => {
  sessionStorage.clear();
  const persona = {emisor: 'issuer', sujeto: 'responsable'};
  const crear = (tag: string) => {
    const params = new BehaviorSubject(convertToParamMap({id: 'plan-local'}));
    TestBed.configureTestingModule({imports: [PoaProgramacion], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}}]})
      .overrideComponent(PoaProgramacion, {set: {template: ''}});
    const session = TestBed.inject(Session);
    session.active.set({id: 'inst', nombre: 'Institución', rol: 'AnalistaPlanificacion', dependenciaId: null, modulos: {pei: false, poa: true}});
    vi.spyOn(session, 'draftScope').mockReturnValue(['issuer', 'analista', 'inst']);
    const fixture = TestBed.createComponent(PoaProgramacion), http = TestBed.inject(HttpTestingController);
    const flush = () => {
      http.expectOne('/api/v1/poas/plan-local/programacion').flush({
        plan: {anio: 2026, estado: 'borrador', revision: 2, inicio: '2026-01-01', fin: '2026-12-31', dependenciaId: 'area'},
        productos: [{id: 'p1', nombre: 'Versión del servidor', estado: 'borrador', versionId: null, descripcion: null, responsablePrincipal: null}],
        actividades: [], responsables: [persona], composiciones: [], historial: [], participaciones: [], involucrados: [], unidades: [], cambiosParticipacion: [], participantesVigentes: [],
      }, {headers: {ETag: tag}});
      http.expectOne('/api/v1/organizacion').flush({dependencias: [], unidadesMedida: []});
      http.expectOne('/api/v1/poas/plan-local/modificaciones').flush([]);
      http.expectOne('/api/v1/poas/plan-local/descartes').flush([]);
    };
    fixture.detectChanges(); flush();
    return {fixture, c: fixture.componentInstance, http, flush};
  };
  const primero = crear('"r1"');
  primero.c.productEditingId = 'p1'; primero.c.productName = 'Ficha pendiente';
  primero.c.productDescription = 'Texto recuperable'; primero.c.productResponsibleKey = JSON.stringify(['issuer', 'responsable']);
  primero.c.rememberProduct(); primero.fixture.destroy(); TestBed.resetTestingModule();
  const {fixture, c, http, flush} = crear('"r2"');
  expect(c.productName).toBe('Ficha pendiente'); expect(c.productDescription).toBe('Texto recuperable');
  expect(c.productDraftLocal?.mensaje()).toContain('El POA cambió');
  http.expectNone(r => r.method === 'PUT' || r.method === 'POST');
  const decision = vi.spyOn(window, 'confirm').mockReturnValue(false);
  c.saveProduct(); http.expectNone(r => r.method === 'PUT');
  decision.mockReturnValue(true); c.saveProduct();
  const guardar = http.expectOne('/api/v1/poas/plan-local/productos/p1');
  expect(guardar.request.headers.get('If-Match')).toBe('"r2"');
  expect(guardar.request.body.descripcion).toBe('Texto recuperable');
  guardar.flush({});
  expect(c.productName).toBe(''); expect(c.productDraftLocal?.mensaje()).toBe(''); expect(sessionStorage.length).toBe(0);
  fixture.detectChanges(); flush();
  http.verify(); decision.mockRestore(); sessionStorage.clear();
});

it('limita las decisiones al área seleccionada y consolida solo sin trámites pendientes', () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'multi'}));
  TestBed.configureTestingModule({imports: [PoaProgramacion], providers: [
    provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}},
  ]}).overrideComponent(PoaProgramacion, {set: {template: ''}});
  const sesion = TestBed.inject(Session);
  const institucion = {id: 'a', nombre: 'Institución', dependenciaId: null, modulos: {pei: false, poa: true}};
  sesion.active.set({...institucion, rol: 'DirectorPlanificacion'});
  const f = TestBed.createComponent(PoaProgramacion);
  const c = f.componentInstance;
  const http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  const area = {composicionId:'c', estado:'pendiente', motivo:null, versionId:'v', numero:1,
    producto:'Instalación', poaVersion:null, area:'Norte', dependenciaId:'norte'};
  http.expectOne('/api/v1/poas/multi/programacion').flush({
    plan: {anio:2026, estado:'borrador', multiArea:true, dependenciaId:'norte'},
    composiciones:[area], productos:[], actividades:[], responsables:[{emisor:'local',sujeto:'norte'}], historial:[],
    areasFormulacion:[{id:'norte', nombre:'Norte', responsables:[{emisor:'local',sujeto:'norte'}]},
      {id:'sur', nombre:'Sur', responsables:[{emisor:'local',sujeto:'sur'}]}],
    participaciones:[], involucrados:[], unidades:[], cambiosParticipacion:[], participantesVigentes:[],
  }, {headers:{ETag:'"r1"'}});
  http.expectOne('/api/v1/organizacion').flush({unidadesMedida:[], dependencias:[]});
  http.expectOne('/api/v1/poas/multi/modificaciones').flush([]);
  http.expectOne('/api/v1/poas/multi/descartes').flush([]);
  expect(c.membersOf('sur')).toEqual([{emisor:'local',sujeto:'sur'}]);
  expect(c.membersOf('desconocida')).toEqual([]);
  expect(c.allowedActions()).toEqual([]);
  sesion.active.set({...institucion, rol:'DirectorArea', dependenciaId:'norte'});
  expect(c.allowedActions()).toEqual(['aprobar_area','devolver','rechazar']);
  c.transition('aprobar_area');
  const req=http.expectOne('/api/v1/poas/multi/transiciones');
  expect(req.request.body.dependenciaId).toBe('norte');
  req.flush({}, {status:412, statusText:'Revisión anterior'});
  sesion.active.set({...institucion, rol:'DirectorArea', dependenciaId:'sur'});
  expect(c.allowedActions()).toEqual([]);
  sesion.active.set({...institucion, rol:'MaximaAutoridad'});
  expect(c.allowedActions()).toEqual([]);
  sesion.active.set({...institucion, rol:'DirectorPlanificacion'});
  c.data.update(data => ({...data!, composiciones:[{...area, estado:'aprobada'}]}));
  expect(c.allowedActions()).toEqual(['consolidar']);
  sesion.active.set({...institucion, rol:'ResponsableArea', dependenciaId:'norte'});
  expect(c.allowedActions()).toEqual([]);
  c.data.update(d => ({...d!, plan:{...d!.plan, estado:'consolidado'}, composiciones:[{...area, estado:'aprobada', puedeRetirar:true}]}));
  expect(c.allowedActions()).toEqual(['retirar']);
  const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  c.transition('retirar');
  http.expectNone('/api/v1/poas/multi/transiciones');
  c.transition('retirar');
  c.transition('retirar');
  const retirar = http.expectOne('/api/v1/poas/multi/transiciones');
  expect(retirar.request.body).toEqual({accion:'retirar', composicionId:'c'});
  expect(retirar.request.headers.get('If-Match')).toBe('"r1"');
  retirar.flush({}, {status:412, statusText:'Revisión anterior'});
  confirmar.mockRestore();
  expect(c.data()?.composiciones[0].estado).toBe('aprobada');
});

it('conserva motivos y versiones elegidas por POA, y retira los que ya no se pueden decidir', () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'uno'}));
  TestBed.configureTestingModule({imports: [PoaProgramacion], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}}]})
    .overrideComponent(PoaProgramacion, {set: {template: ''}});
  TestBed.inject(Session).active.set({id: 'inst', nombre: 'Institución', rol: 'DirectorArea', dependenciaId: 'area', modulos: {pei: false, poa: true}});
  const http = TestBed.inject(HttpTestingController), confirmar = vi.spyOn(window, 'confirm');
  const responder = (id: string, estado = 'en_revision_area') => {
    http.expectOne(`/api/v1/poas/${id}/programacion`).flush({plan: {anio: 2026, estado: 'formulacion', dependenciaId: 'area'},
      productos: [{id: 'p', nombre: 'P', estado, versionId: null}, {id: 'q', nombre: 'Q', estado: 'aprobado_tecnico', versionId: 'v'}],
      actividades: [], composiciones: []}, {headers: {ETag: '"1"'}});
    http.expectOne('/api/v1/organizacion').flush({dependencias: [], unidadesMedida: []});
    http.expectOne(`/api/v1/poas/${id}/modificaciones`).flush([]);
    http.expectOne(`/api/v1/poas/${id}/descartes`).flush([]);
  };
  const f = TestBed.createComponent(PoaProgramacion), c = f.componentInstance;
  f.detectChanges(); responder('uno');
  c.reason = 'Falta soporte'; c.motivos['p'] = 'Precisar la meta'; c.seleccion.add('v');
  expect(c.canLeave()).toBe(true);
  c.reload(); f.detectChanges(); responder('uno');
  expect(c.motivos['p']).toBe('Precisar la meta');
  params.next(convertToParamMap({id: 'dos'})); f.detectChanges(); responder('dos');
  expect([c.reason, c.motivos, c.seleccion.size]).toEqual(['', {}, 0]);
  params.next(convertToParamMap({id: 'uno'})); f.detectChanges(); responder('uno');
  expect([c.reason, c.motivos['p'], c.seleccion.has('v')]).toEqual(['Falta soporte', 'Precisar la meta', true]);
  f.destroy();
  params.next(convertToParamMap({id: 'uno'}));
  const vuelta = TestBed.createComponent(PoaProgramacion);
  vuelta.detectChanges(); responder('uno', 'en_revision_tecnica');
  expect(vuelta.componentInstance.reason).toBe('Falta soporte');
  expect(vuelta.componentInstance.motivos).toEqual({});
  expect(confirmar).not.toHaveBeenCalled(); confirmar.mockRestore();
  http.verify();
});
