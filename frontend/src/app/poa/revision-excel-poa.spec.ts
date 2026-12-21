import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {RevisionExcelPoa} from './revision-excel-poa';
import {Session} from '../auth/session';

it('muestra ambas filas, permite corregirlas e invalida la comprobación al editar', async () => {
  TestBed.configureTestingModule({imports: [RevisionExcelPoa], providers: [provideHttpClient(), provideHttpClientTesting()]});
  const fixture = TestBed.createComponent(RevisionExcelPoa);
  const http = TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('url', '/api/poas/1');
  fixture.componentRef.setInput('etag', '"r1"');
  fixture.componentRef.setInput('responsables', []);
  fixture.detectChanges();
  const fila = {codigo: '8', actividad: '', unidad: 'unidad', meta: '1', meses: ['1', ...Array(11).fill(null)], responsable: 'Cargo'};
  http.expectOne('/api/poas/1/excel').flush({id: 'carga', confirmada: false, revision: {
    institucion: 'Institución', area: 'Área', periodo: '2026', incidencias: [],
    filas: [{...fila, filaExcel: 19, producto: 'Producto 8 primero'}, {...fila, filaExcel: 20, producto: 'Producto 8 segundo'}],
  }});
  fixture.detectChanges(); await fixture.whenStable();
  const view: HTMLElement = fixture.nativeElement;
  expect(view.textContent).toContain('Fila 19 · Producto 8 primero');
  expect(view.textContent).toContain('Fila 20 · Producto 8 segundo');
  const button = Array.from(view.querySelectorAll('button')).find(b => b.textContent?.includes('Comprobar'))!;
  button.click(); fixture.detectChanges();
  expect(view.textContent).toContain('Numeración repetida en filas 19, 20');
  expect(view.textContent).toContain('Especifica la actividad');
  const inputs = view.querySelectorAll<HTMLInputElement>('fieldset input');
  inputs[0].value = '9'; inputs[0].dispatchEvent(new Event('input'));
  fixture.detectChanges();
  expect(view.textContent).not.toContain('Comprobación de códigos, actividades y metas:');
  button.click(); fixture.detectChanges();
  expect(view.textContent).not.toContain('Numeración repetida en filas 19, 20');
  expect(view.textContent).toContain('Especifica la actividad');
  http.verify();
});

it('conserva la referencia de origen, exige selección humana y retiene las correcciones tras un rechazo', () => {
  TestBed.configureTestingModule({imports: [RevisionExcelPoa], providers: [provideHttpClient(), provideHttpClientTesting()]});
  const fixture = TestBed.createComponent(RevisionExcelPoa), http = TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('url', '/api/poas/integrado');
  fixture.componentRef.setInput('etag', '"r4"'); fixture.componentRef.setInput('responsables', []);
  fixture.detectChanges();
  const carga = {id:'excel',confirmada:false,estrategia:{versionId:'v',nombre:'PEI oficial',numero:2,ejes:[
    {id:'e1',nombre:'Calidad institucional',activo:true,objetivos:[{id:'o1',codigo:'OE1',nombre:'Atender',activo:true}]},
    {id:'inactivo',nombre:'Eje desactivado',activo:false,objetivos:[]},
  ]},revision:{institucion:'Institución',area:'Área',periodo:'2026',incidencias:[],filas:[
    {filaExcel:12,codigo:'1',producto:'Producto 1',actividad:'Atender',unidad:'unidad',meta:'1',meses:['1',...Array(11).fill(null)],responsable:'Cargo',eje:'Eje 4 original'},
  ]}};
  http.expectOne('/api/poas/integrado/excel').flush(carga); fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('Eje 4 original');
  expect(fixture.nativeElement.textContent).toContain('PEI oficial · Versión 2');
  expect(fixture.nativeElement.textContent).not.toContain('Eje desactivado');
  expect(fixture.componentInstance.propuestas[0].ejeId).toBeNull();
  http.expectNone(r=>r.method==='POST');
  const fila=fixture.componentInstance.propuestas[0];
  fila.ejeId='e1';fila.objetivoId='o1';fila.motivoAlineacion='Corrección revisada por Planificación';
  fixture.componentInstance.confirmar(fixture.componentInstance.datos()!);
  const post=http.expectOne('/api/poas/integrado/excel/excel/confirmar');
  expect(post.request.headers.get('If-Match')).toBe('"r4"');
  expect(post.request.body.filas[0]).toMatchObject({ejeId:'e1',objetivoId:'o1',motivoAlineacion:fila.motivoAlineacion});
  post.flush({errors:{'fila 12: ejeId':['La referencia cambió.']}},{status:422,statusText:'Unprocessable Entity'});
  expect(fixture.componentInstance.propuestas[0]).toBe(fila);
  expect(fixture.componentInstance.datos()?.confirmada).toBe(false);
  expect(fixture.componentInstance.error()).toContain('fila 12: ejeId');
  http.verify();
});

it('cancela una incorporación pendiente y limpia la revisión al terminar la sesión', () => {
  TestBed.configureTestingModule({imports:[RevisionExcelPoa],providers:[provideHttpClient(),provideHttpClientTesting()]});
  const fixture=TestBed.createComponent(RevisionExcelPoa),http=TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('url','/api/poas/a');fixture.componentRef.setInput('etag','"r1"');fixture.componentRef.setInput('responsables',[]);
  fixture.detectChanges();
  http.expectOne('/api/poas/a/excel').flush({id:'c',confirmada:false,revision:{institucion:'I',area:'A',periodo:'2026',filas:[],incidencias:[]}});
  fixture.componentInstance.confirmar(fixture.componentInstance.datos()!);
  const post=http.expectOne('/api/poas/a/excel/c/confirmar');
  TestBed.inject(Session).expire();
  expect(post.cancelled).toBe(true);expect(fixture.componentInstance.datos()).toBeNull();
  expect(fixture.componentInstance.ocupado()).toBe(false);http.verify();
});

it('separa la revisión del área adicional y exige resolver referencias antes de enviarla', () => {
  TestBed.configureTestingModule({imports:[RevisionExcelPoa],providers:[provideHttpClient(),provideHttpClientTesting()]});
  const f = TestBed.createComponent(RevisionExcelPoa), http = TestBed.inject(HttpTestingController);
  const c = f.componentInstance;
  f.componentRef.setInput('url', '/api/poas/multi');
  f.componentRef.setInput('etag', '"r3"');
  f.componentRef.setInput('responsables', [{emisor:'local', sujeto:'principal'}]);
  f.componentRef.setInput('areas', [{id:'a', nombre:'Norte'}, {id:'b', nombre:'Sur'}]);
  f.componentRef.setInput('catalogo', [{codigo:'unidad', nombre:'Unidad'}]);
  f.detectChanges();
  http.expectNone(() => true);
  expect(f.nativeElement.querySelector('input[type="file"]').disabled).toBe(true);
  c.seleccion.set('b'); f.detectChanges();
  const ruta = '/api/poas/multi/excel?dependenciaId=b';
  http.expectOne(ruta).flush(null, {status:204, statusText:'No Content'});
  c.cargar(new File(['archivo'], 'poa.xlsx'));
  const carga = http.expectOne(ruta);
  expect(carga.request.headers.get('If-Match')).toBe('"r3"');
  const responsable = {emisor:'local', sujeto:'secundaria', nombre:'Luis', responsable:true, dependenciaId:'b'};
  const persona = {emisor:'local', sujeto:'apoyo', nombre:'Eva', responsable:false, dependenciaId:'a'};
  carga.flush({id:'revision', dependenciaId:'b', confirmada:false, requiereMotivoDestino:true, cuentas:[responsable, persona],
    revision:{institucion:'I', area:'A', periodo:'2026', incidencias:[], filas:[{
      filaExcel:12, codigo:'1', producto:'Producto', actividad:'Verificar', meta:'1', unidad:'unidad',
      responsable:'Cargo', meses:['1', ...Array(11).fill(null)], referenciasInvolucrados:['Eva', 'Invitados'],
    }]}});
  f.detectChanges();
  expect(c.responsablesArea()).toEqual([responsable]);
  expect(c.involucrados()).toEqual([persona]);
  const pendiente = c.datos()!;
  const fila = c.propuestas[0];
  fila.cuenta = responsable;
  c.motivoDestino = 'Validado el traslado a Sur';
  Object.assign(fila.vinculos[0], {accion:'proponer', persona, unidadOrigenId:'a', responsabilidad:'Revisar'});
  c.confirmar(pendiente);
  http.expectNone(r => r.method === 'POST');
  Object.assign(fila.vinculos[1], {accion:'excluir', motivoExclusion:'Referencia informativa'});
  c.confirmar(pendiente);
  const peticion = http.expectOne('/api/poas/multi/excel/revision/confirmar');
  expect(peticion.request.body.motivoDestino).toBe(c.motivoDestino);
  expect(peticion.request.body.filas[0].participantes).toEqual([
    {origen:'Eva', persona:{emisor:'local', sujeto:'apoyo'}, unidadOrigenId:'a', responsabilidad:'Revisar', avanzar:false, evidenciar:false},
    {origen:'Invitados', motivoExclusion:'Referencia informativa'},
  ]);
  peticion.flush({}, {status:422, statusText:'Inválida'});
  c.seleccion.set('a'); f.detectChanges();
  expect(c.propuestas).toEqual([]);
  c.confirmar(pendiente);
  http.expectOne('/api/poas/multi/excel?dependenciaId=a').flush(null, {status:204, statusText:'No Content'});
  http.verify();
});
it('recupera el Excel del POA sin reenviar y coteja las cuentas con el directorio vigente', async () => {
  sessionStorage.clear();
  TestBed.configureTestingModule({imports:[RevisionExcelPoa], providers:[provideHttpClient(), provideHttpClientTesting()]});
  const session = TestBed.inject(Session);
  session.active.set({id:'inst', nombre:'Institución', rol:'AnalistaPlanificacion', dependenciaId:null, modulos:{pei:true,poa:true}});
  vi.spyOn(session, 'draftScope').mockReturnValue(['realm','ana','inst']);
  const http = TestBed.inject(HttpTestingController);
  const cuenta = {emisor:'local', sujeto:'ana', responsable:true, dependenciaId:'a'};
  async function abrir(cuentas: typeof cuenta[]) {
    const f = TestBed.createComponent(RevisionExcelPoa);
    f.componentRef.setInput('url', '/poa'); f.componentRef.setInput('etag', '"v1"');
    f.componentRef.setInput('responsables', []); f.detectChanges();
    http.expectOne('/poa/excel').flush({id:'matriz', confirmada:false, cuentas, revision:{
      incidencias:[], filas:[{filaExcel:12, codigo:'1', producto:'Producto', actividad:'Atender', meta:'1',
        unidad:'unidad', responsable:'Cargo', meses:['1', ...Array(11).fill(null)]}],
    }});
    f.detectChanges(); await f.whenStable();
    return f;
  }
  const a = await abrir([cuenta]);
  const codigo = a.nativeElement.querySelector('fieldset input');
  codigo.value = '17'; codigo.dispatchEvent(new Event('input', {bubbles:true}));
  a.destroy();
  const b = await abrir([cuenta]);
  const c = b.componentInstance;
  expect(c.propuestas[0].codigo).toBe('17');
  c.propuestas[0].cuenta = c.responsablesArea()[0];
  c.confirmar(c.datos()!);
  http.expectOne('/poa/excel/matriz/confirmar').error(new ProgressEvent('error'));
  b.destroy();
  const otra = await abrir([{...cuenta}]);
  expect(otra.componentInstance.propuestas[0].cuenta).toBe(otra.componentInstance.responsablesArea()[0]);
  otra.destroy();
  const final = (await abrir([])).componentInstance;
  expect(final.propuestas[0].cuenta).toBeNull();
  expect(final.propuestas[0].codigo).toBe('17');
  http.expectNone(r => r.method === 'POST');
  final.confirmar(final.datos()!);
  http.expectOne('/poa/excel/matriz/confirmar').flush({});
  expect(sessionStorage.length).toBe(0);
  http.verify();
});
