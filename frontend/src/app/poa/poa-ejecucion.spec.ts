import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { Session } from '../auth/session';
import { PoaEjecucion } from './poa-ejecucion';
// La pantalla consulta los nombres de las actividades del POA; estas pruebas no los necesitan.
const sinProgramacion=(http:HttpTestingController)=>http.match(r=>r.url.endsWith('/programacion')).forEach(r=>r.cancelled||r.flush({actividades:[]}));

it('clasifica la declaración antes de redondear el porcentaje', () => {
  TestBed.configureTestingModule({imports:[PoaEjecucion],providers:[provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide:Session,useValue:{active:()=>({rol:'DirectorArea'})}}]});
  const f=TestBed.createComponent(PoaEjecucion), http=TestBed.inject(HttpTestingController), url='/api/v1/poas/plan/ejecucion';
  const avances=[69.996,70,89.996,90,110].map((valor,i)=>({id:String(i),valor,regla:'acumulativa',metaAlDeclarar:100,periodo:'2026-01-01',evidencias:[]}));
  avances.push({id:'sin-regla',valor:99,regla:'promedio',metaAlDeclarar:100,periodo:'2026-01-01',evidencias:[]});
  http.expectOne(url).flush({avances,cierres:[],regularizaciones:[]});
  http.expectOne(url+'/cierre-anual').flush(null);
  sinProgramacion(http); f.detectChanges();
  const filas = Array.from<HTMLElement>(f.nativeElement.querySelectorAll('.ejec-avance'));
  expect(filas.map(fila=>fila.dataset['semaforo'])).toEqual(['rojo','amarillo','amarillo','verde','verde','sin_regla']);
  expect(filas[0].textContent).toContain('Cumplimiento declarado');
  expect(filas[0].textContent).toContain('69.996 %');
  http.verify();
});

it('el Director observa una evidencia con motivo y vuelve a consultar el historial', () => {
  TestBed.configureTestingModule({ imports: [PoaEjecucion], providers: [provideHttpClient(), provideHttpClientTesting(),
    {provide: ActivatedRoute, useValue: {snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide: Session, useValue:{active:()=>({rol:'DirectorArea'})}}] });
  const fixture=TestBed.createComponent(PoaEjecucion), http=TestBed.inject(HttpTestingController), url='/api/v1/poas/plan/ejecucion';
  const row={id:'avance',periodo:'2026-01-01',valor:10,resultado:'Concluido',evidencias:[{id:'evid',version:1,tipo:'acta',estado:'presentada',referencia:'Acta 23'}]};
  const respuesta={avances:[row],cierres:[],regularizaciones:[]};http.expectOne(url).flush(respuesta);http.expectOne(url+'/cierre-anual').flush(null);fixture.detectChanges();
  const root:HTMLElement=fixture.nativeElement;
  const destino=root.querySelector<HTMLElement>('#cierres-ejecucion')!;
  const scroll=vi.fn();destino.scrollIntoView=scroll;
  const navegacion=root.querySelector('nav[aria-label="Secciones de ejecución"]')!;
  expect(navegacion.querySelectorAll('button')).toHaveLength(4);
  (navegacion.querySelectorAll('button')[1] as HTMLButtonElement).click();
  expect(scroll).toHaveBeenCalledWith({block:'start'});
  expect(document.activeElement).toBe(destino);
  const form=root.querySelector<HTMLFormElement>('form[aria-label="Revisar evidencia"]');expect(form).not.toBeNull();
  const select=form!.querySelector('select')!, motivo=form!.querySelector('textarea')!;select.value='observada';motivo.value='Falta firma';form!.dispatchEvent(new Event('submit',{cancelable:true}));
  const post=http.expectOne(url+'/evidencias/evid/revision');expect(post.request.method).toBe('POST');expect(post.request.body).toEqual({estado:'observada',observacion:'Falta firma'});post.flush({});
  row.evidencias[0].estado='observada';http.expectOne(url).flush(respuesta);fixture.detectChanges();expect(root.textContent).toContain('observada');sinProgramacion(http);http.verify();
});

it('al validar una corrección actualiza también el estado visible de la evidencia', () => {
  TestBed.configureTestingModule({imports:[PoaEjecucion],providers:[provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide:Session,useValue:{active:()=>({rol:'DirectorArea'})}}]});
  const f=TestBed.createComponent(PoaEjecucion), http=TestBed.inject(HttpTestingController), url='/api/v1/poas/plan/ejecucion';
  const correcciones=url+'/evidencias/acta/correcciones';
  const evidencia={id:'acta',version:1,tipo:'acta',estado:'correccion_pendiente',referencia:'Acta 23'};
  const data={avances:[{id:'avance',periodo:'2026-01-01',evidencias:[evidencia]}],cierres:[],regularizaciones:[]};
  http.expectOne(url).flush(data); http.expectOne(url+'/cierre-anual').flush(null); f.detectChanges();
  const root:HTMLElement=f.nativeElement, panel=root.querySelector<HTMLDetailsElement>('app-poa-correcciones details')!;
  panel.open=true;panel.dispatchEvent(new Event('toggle'));
  const previo={expediente:'exp',paso:4,accion:'corregir',detalle:'Acta legible',sujeto:'autor',fecha:'2026-01-01'};
  http.expectOne(correcciones).flush([previo]);f.detectChanges();
  const form=panel.querySelector('form')!;form.querySelector('textarea')!.value='Firma cotejada';form.dispatchEvent(new Event('submit',{cancelable:true}));
  const post=http.expectOne(correcciones);expect(post.request.body.accion).toBe('validar');post.flush({});
  http.expectOne(correcciones).flush([previo,{...previo,paso:5,accion:'validar'}]);
  http.expectOne(url).flush({...data,avances:[{...data.avances[0],evidencias:[{...evidencia,estado:'validada'}]}]});f.detectChanges();
  expect(root.textContent).toContain('acta · validada · Acta 23');sinProgramacion(http);http.verify();
});

it('regulariza solo evidencias pendientes del cierre y muestra el resultado original por separado', () => {
  TestBed.configureTestingModule({ imports: [PoaEjecucion], providers: [provideHttpClient(), provideHttpClientTesting(),
    {provide: ActivatedRoute, useValue: {snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide: Session, useValue:{active:()=>({rol:'DirectorPlanificacion'})}}] });
  const fixture = TestBed.createComponent(PoaEjecucion), http = TestBed.inject(HttpTestingController);
  const url = '/api/v1/poas/plan/ejecucion';
  const evidencia = { id:'pendiente', version:1, tipo:'acta', estado:'presentada', referencia:'Acta 23' };
  const avances = [{id:'avance', periodo:'2026-03-01', valor:2, resultado:'Dos casos',
    evidencias:[evidencia,{...evidencia,id:'validada',version:2,estado:'validada'}]}];
  const cierres = [{id:'cierre',periodo:'2026-01-01',resultado:{actividades:[{actividadId:'actividad',programado:10,declarado:10,verificado:9,regla:'acumulativa',unidad:'casos',cumplimientoDeclarado:100,cumplimientoVerificado:90,semaforo:'verde',detallePendiente:[{valor:1,evidencias:['pendiente']}]}]}}];
  http.expectOne(url).flush({avances,cierres,regularizaciones:[]});
  http.expectOne(url+'/cierre-anual').flush(null);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  expect(root.querySelector('form[aria-label="Revisar evidencia"]')).toBeNull();
  expect(root.textContent).toContain('Declarado: 10 casos (100 %)');
  expect(root.textContent).toContain('Verificado: 9 casos (90 %)');
  expect(root.textContent).toContain('Semáforo oficial: verde');
  expect(root.textContent).toContain('Pendiente: 1 casos');
  const forms = root.querySelectorAll<HTMLFormElement>('form[aria-label="Regularizar evidencia"]');
  expect(forms).toHaveLength(1);
  const form = forms[0];
  form.querySelector('input')!.value = '2027-01-01';
  form.querySelector('textarea')!.value = 'Soporte cotejado';
  form.dispatchEvent(new Event('submit',{cancelable:true}));
  const post = http.expectOne(url+'/regularizaciones');
  expect(post.request.body).toEqual({cierreId:'cierre',evidenciaId:'pendiente',decision:'validada',periodoResolucion:'2027-01-01',motivo:'Soporte cotejado'});
  post.flush({});
  http.expectOne(url).flush({avances,cierres,regularizaciones:[{id:'reg',evidenciaId:'pendiente',decision:'validada',periodoOrigen:'2026-03-01',periodoCierre:'2026-01-01',periodoResolucion:'2027-01-01',verificadoOriginal:0,verificadoRegularizado:2,diferenciaValor:2,sujeto:'director',motivo:'Soporte cotejado'}]});
  fixture.detectChanges();
  expect(root.textContent).toContain('verificado original 0, regularizado 2');
  expect(root.querySelector('form[aria-label="Regularizar evidencia"]')).toBeNull();
  sinProgramacion(http);http.verify();
});
it('conserva el corte de tres declarados y uno verificado después de regularizar', () => {
  TestBed.configureTestingModule({imports:[PoaEjecucion],providers:[provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide:Session,useValue:{active:()=>({rol:'DirectorPlanificacion'})}}]});
  const fixture=TestBed.createComponent(PoaEjecucion),http=TestBed.inject(HttpTestingController);
  const url='/api/v1/poas/plan/ejecucion';
  const avances=[{id:'avance',periodo:'2026-03-01',valor:2,resultado:'Dos instalaciones',evidencias:[{id:'soporte',version:1,tipo:'acta',estado:'presentada',referencia:'Acta pendiente'}]}];
  const cierres=[{id:'corte',periodo:'2026-01-01',resultado:{actividades:[{actividadId:'a',nombreActividad:'Instalar servidores',unidad:'servidores',regla:'acumulativa',programado:3,declarado:3,verificado:1,cumplimientoDeclarado:100,cumplimientoVerificado:33.33,semaforo:'rojo',accionCorrectiva:'Revisar soportes',detallePendiente:[{ejecucionId:'avance',valor:2,evidencias:['soporte']}]}]}}];
  http.expectOne(url).flush({avances,cierres,regularizaciones:[]});
  http.expectOne(url+'/cierre-anual').flush(null);fixture.detectChanges();
  const root:HTMLElement=fixture.nativeElement;
  const verificarOriginal=()=>{
    expect(root.textContent).toContain('Declarado: 3 servidores (100 %)');
    expect(root.textContent).toContain('Verificado: 1 servidores (33.33 %)');
    expect(root.textContent).toContain('Semáforo oficial: rojo');
    expect(root.textContent).toContain('Acción correctiva al cierre: Revisar soportes');
    expect(root.textContent).toContain('Pendiente: 2 servidores');
  };
  verificarOriginal();
  const form=root.querySelector<HTMLFormElement>('form[aria-label="Regularizar evidencia"]')!;
  form.querySelector('input')!.value='2026-04-01';form.querySelector('textarea')!.value='Acta cotejada';
  form.dispatchEvent(new Event('submit',{cancelable:true}));
  const post=http.expectOne(url+'/regularizaciones');
  expect(post.request.body).toEqual({cierreId:'corte',evidenciaId:'soporte',decision:'validada',periodoResolucion:'2026-04-01',motivo:'Acta cotejada'});
  post.flush({});
  http.expectOne(url).flush({avances,cierres,regularizaciones:[{id:'reg',evidenciaId:'soporte',decision:'validada',periodoOrigen:'2026-03-01',periodoCierre:'2026-01-01',periodoResolucion:'2026-04-01',verificadoOriginal:1,verificadoRegularizado:3,diferenciaValor:2,sujeto:'planificacion',motivo:'Acta cotejada'}]});
  fixture.detectChanges();verificarOriginal();
  expect(root.textContent).toContain('verificado original 1, regularizado 3 (diferencia 2)');
  expect(root.querySelector('form[aria-label="Regularizar evidencia"]')).toBeNull();
  sinProgramacion(http);http.verify();
});
it('Planificación completa la acción pendiente sin perder la fecha del cierre rechazado', () => {
  TestBed.configureTestingModule({imports:[PoaEjecucion],providers:[provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide:Session,useValue:{active:()=>({rol:'DirectorPlanificacion'})}}]});
  const f=TestBed.createComponent(PoaEjecucion),http=TestBed.inject(HttpTestingController),url='/api/v1/poas/plan/ejecucion';
  const respuesta={avances:[],cierres:[],regularizaciones:[]};http.expectOne(url).flush(respuesta);http.expectOne(url+'/cierre-anual').flush(null);f.detectChanges();
  const form:HTMLFormElement=f.nativeElement.querySelector('form[aria-label="Cerrar trimestre"]');
  const fecha=form.querySelector('input')!;fecha.value='2002-01-01';const enviar=()=>form.dispatchEvent(new Event('submit',{cancelable:true}));
  enviar();const ruta=url+'/cierres?periodo=2002-01-01';http.expectOne(ruta).flush({title:'Falta la acción',pendientes:[{id:'actividad',nombre:'Cobertura'}]},{status:422,statusText:'Unprocessable Entity'});f.detectChanges();
  expect(form.textContent).toContain('Acción correctiva para Cobertura');expect(fecha.value).toBe('2002-01-01');
  form.querySelector('textarea')!.value='Cotejar el padrón';enviar();const reintento=http.expectOne(ruta);expect(reintento.request.body).toEqual({actividad:'Cotejar el padrón'});reintento.flush({});http.expectOne(url).flush(respuesta);f.detectChanges();expect(form.querySelector('textarea')).toBeNull();sinProgramacion(http);http.verify();
});
it('filtra por área y responsable sin atribuir cierres antiguos', () => {
  TestBed.configureTestingModule({imports:[PoaEjecucion],providers:[provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide:Session,useValue:{active:()=>({rol:'DirectorPlanificacion'})}}]});
  const f=TestBed.createComponent(PoaEjecucion),http=TestBed.inject(HttpTestingController),url='/api/v1/poas/plan/ejecucion';
  const actividades=[{actividadId:'a',areaId:'Norte',responsable:'Ana'},{actividadId:'b',areaId:'Sur',responsable:'Ana'},{actividadId:'c'}];
  http.expectOne(url).flush({avances:[],regularizaciones:[],cierres:[{id:'1',periodo:'2002-01-01',resultado:{actividades}}]});
  http.expectOne(url+'/cierre-anual').flush(null);f.detectChanges();
  const elegir=(id:string,valor:string)=>{
    const select=f.nativeElement.querySelector(id);select.value=valor;select.dispatchEvent(new Event('change'));f.detectChanges();
  };
  expect(f.componentInstance.totalFiltrado()).toBe(3);
  elegir('#agrupar-cierre','areaId');
  const grupos=()=>Array.from(f.nativeElement.querySelectorAll('[data-grupo]'),(n:any)=>n.textContent.trim());
  expect(grupos()).toEqual(['Norte: 1','Sur: 1','Sin dato: 1']);
  elegir('#responsable-cierre','Ana');expect(f.componentInstance.totalFiltrado()).toBe(2);
  expect(grupos()).toEqual(['Norte: 1','Sur: 1']);
  elegir('#area-cierre','Sur');expect(f.componentInstance.cortesFiltrados()[0].actividades.map(a=>a.actividadId)).toEqual(['b']);
  elegir('#nivel-cierre','rojo');
  expect(f.nativeElement.textContent).toContain('No hay resultados para los filtros seleccionados.');
  sinProgramacion(http);http.verify();
});

it('RF-055: distingue cobertura al cierre de cumplimiento y cuenta cada actividad una vez', () => {
  TestBed.configureTestingModule({imports:[PoaEjecucion],providers:[provideHttpClient(),provideHttpClientTesting(),
    {provide:ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:'plan'})}}},
    {provide:Session,useValue:{active:()=>({rol:'DirectorPlanificacion'})}}]});
  const f=TestBed.createComponent(PoaEjecucion), http=TestBed.inject(HttpTestingController);
  const url='/api/v1/poas/plan/ejecucion';
  const actividades=Array.from({length:10},(_,i)=>({actividadId:String(i),programado:1,declarado:1,
    verificado:i===9?0:1,unidad:'unidad',areaId:i===9?'Sur':'Norte',
    detallePendiente:i===9?[{ejecucionId:'p',valor:1,evidencias:['a','b']}]:[]}));
  http.expectOne(url).flush({avances:[],regularizaciones:[],cierres:[{id:'1',periodo:'2026-01-01',
    resultado:{actividades:[...actividades,{actividadId:'cero',programado:0},{actividadId:'sin-meta',programado:null}]}}]});
  http.expectOne(url+'/cierre-anual').flush(null);sinProgramacion(http);f.detectChanges();
  const resumen=()=>f.nativeElement.querySelector('[aria-label="Cobertura al cierre"]')?.textContent;
  expect(resumen()).toContain('Declaradas: 10 de 10 (100 %)');
  expect(resumen()).toContain('Verificadas: 9 de 10 (90 %)');
  expect(resumen()).toContain('Pendientes de revisión: 1');
  expect(resumen()).toContain('Declaraciones pendientes: 1');
  f.componentInstance.fArea.set('Sur');f.detectChanges();
  expect(resumen()).toContain('Verificadas: 0 de 1 (0 %)');
  actividades[9].detallePendiente.push({ejecucionId:'q',valor:2,evidencias:['c']});
  f.componentInstance.closures.set([{id:'3',periodo:'2026-01-01',resultado:{actividades:[
    {...actividades[9],programado:3,declarado:3,cumplimientoDeclarado:100,cumplimientoVerificado:0},
  ]}}]);
  f.detectChanges();
  expect(resumen()).toContain('Pendientes de revisión: 1');
  expect(resumen()).toContain('Declaraciones pendientes: 2');
  f.componentInstance.fArea.set('');
  f.componentInstance.closures.set([{id:'2',periodo:'2026-04-01',resultado:{actividades:[
    {...actividades[0],declarado:0,verificado:0,cumplimientoDeclarado:0,cumplimientoVerificado:0},
    {...actividades[1],declarado:null,verificado:0,cumplimientoDeclarado:null,cumplimientoVerificado:0},
  ]}}]);
  f.detectChanges();
  expect(resumen()).toContain('Verificadas: 1 de 2 (50 %)');
  expect(resumen()).toContain('Sin reporte: 1');
  http.verify();
});
