import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Session } from '../auth/session';
import { InformePoa, PoaInforme, ResultadoInforme } from './poa-informe';

const fila = (extra: Partial<ResultadoInforme>): ResultadoInforme => ({
  poaId: 'plan', productoId: 'producto', producto: 'Infraestructura', actividadId: 'a', actividad: 'Instalar servidores',
  responsable: 'responsable', ejeId: null, eje: null, programado: 3, declarado: 3, verificado: 1,
  cumplimiento: 33.33, semaforo: 'rojo', estado: 'pendiente', regla: 'acumulativa', sinProgramacion: false, metaCero: false, sinDeclaracion: false, sinReglaValidada: false, detalleMensual: null, ...extra,
});
const informe = (filas: ResultadoInforme[]): InformePoa => ({
  anio: 2026, trimestre: 1, desde: '2026-01-01', hasta: '2026-03-31', version: 3, versiones: [3, 2, 1],
  areas: [{dependenciaId: 'area', area: 'Tecnología', grupos: [{unidad: 'unidad', regla: 'acumulativa', actividades: filas.length,
    distribucion: {verde: 0, amarillo: 0, rojo: 1, noAplica: filas.length - 1, sinReglaValidada: filas.filter(r => r.sinReglaValidada).length}, totales: null, resultados: filas}]}],
  institucion: {grupos: []},
});
function preparar() {
  TestBed.configureTestingModule({imports: [PoaInforme], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
  const session = TestBed.inject(Session);
  session.active.set({id: 'institucion', nombre: 'Institución', rol: 'Auditor', dependenciaId: null, modulos: {pei: false, poa: true}});
  const fixture = TestBed.createComponent(PoaInforme);
  fixture.componentInstance.anio = 2026;
  fixture.detectChanges();
  return {fixture, component: fixture.componentInstance, http: TestBed.inject(HttpTestingController), session};
}

it('distingue cantidades declaradas, verificadas, cero y ausencia de programación', () => {
  const {fixture, component, http} = preparar();
  http.expectOne(r => r.url === '/api/v1/poas/informe' && r.params.get('anio') === '2026').flush(informe([
    fila({}), fila({actividadId: 'b', actividad: 'Sin meta este trimestre', programado: null, declarado: null, verificado: null, cumplimiento: null, semaforo: 'no_aplica', sinProgramacion: true}),
    fila({actividadId: 'c', actividad: 'Cero explícito', programado: 0, cumplimiento: null, semaforo: 'no_aplica', metaCero: true}),
    fila({actividadId: 'd', actividad: 'Meta sin fórmula validada', regla: 'promedio', programado: null, declarado: null, verificado: null, cumplimiento: null, semaforo: null, sinProgramacion: false, sinDeclaracion: true, sinReglaValidada: true, detalleMensual: [{periodo: '2026-01-01', programado: 0, declarado: 0, verificado: 0, estado: 'verificada'}]}),
  ]));
  fixture.detectChanges();
  const view: HTMLElement = fixture.nativeElement;
  expect(view.textContent).toContain('33.33 %');
  expect(view.textContent).toContain('Sin programación');
  expect(view.textContent).toContain('Meta explícita cero');
  expect(view.textContent).toContain('Sin regla validada');
  expect(view.textContent).toContain('2026-01-01 · Programado: 0');
  expect(view.querySelector('a[href="/poas/plan/ejecucion"]')).not.toBeNull();
  expect(component.filas().length).toBe(4);
  expect(view.querySelector('#informe-eje')).toBeNull();
  component.area = 'area'; component.producto = 'producto'; component.responsable = 'responsable'; component.semaforo = 'rojo';
  component.consultar();
  const filtrada = http.expectOne(r => r.url === '/api/v1/poas/informe' && r.params.get('semaforo') === 'rojo');
  expect(filtrada.request.params.get('dependenciaId')).toBe('area');
  expect(filtrada.request.params.get('productoId')).toBe('producto');
  expect(filtrada.request.params.get('responsable')).toBe('responsable');
  expect(component.data()).toBeNull();
  filtrada.flush(informe([fila({})]));
  fixture.detectChanges();
  expect(component.filas().length).toBe(1);
  http.verify();
});

it('conserva filtros ante un fallo y cancela consultas anteriores al cambiar de período', () => {
  const {fixture, component, http} = preparar();
  http.expectOne(r => r.url === '/api/v1/poas/informe').flush(informe([fila({})]));
  component.semaforo = 'rojo'; component.consultar();
  http.expectOne(r => r.params.get('semaforo') === 'rojo').flush({}, {status: 503, statusText: 'Service Unavailable'});
  expect(component.semaforo).toBe('rojo'); expect(component.data()).toBeNull();
  fixture.detectChanges(); expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('reintentar');
  component.consultar();
  const anterior = http.expectOne(r => r.params.get('semaforo') === 'rojo');
  component.trimestre = '2'; component.consultar();
  expect(anterior.cancelled).toBe(true);
  const actual = http.expectOne(r => r.params.get('trimestre') === '2');
  expect(actual.request.params.has('semaforo')).toBe(false);
  actual.flush({...informe([]), trimestre: 2});
  fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('No hay resultados para estos filtros');
  http.verify();
});

it('borra datos, opciones y solicitudes pendientes al perder el contexto institucional', () => {
  const {fixture, component, http, session} = preparar();
  http.expectOne(r => r.url === '/api/v1/poas/informe').flush(informe([fila({})]));
  expect(component.productos().length).toBe(1);
  component.consultar(); const pendiente = http.expectOne(r => r.url === '/api/v1/poas/informe');
  session.expire(); fixture.detectChanges();
  expect(pendiente.cancelled).toBe(true); expect(component.data()).toBeNull(); expect(component.opciones()).toBeNull();
  expect(component.productos()).toEqual([]); expect(component.loading()).toBe(false);
  http.verify();
});

it('limita la consulta a una publicación, muestra la verificación y permite restablecer la vigente', () => {
  const {fixture, component, http} = preparar();
  http.expectOne(r => r.url === '/api/v1/poas/informe' && !r.params.has('version')).flush(informe([fila({})]));
  fixture.detectChanges();
  const view: HTMLElement = fixture.nativeElement;
  expect(view.querySelectorAll('#informe-version option').length).toBe(4);
  component.version = '2'; component.estado = 'verificada';
  component.consultar();
  const historica = http.expectOne(r => r.params.get('version') === '2' && r.params.get('estado') === 'verificada');
  historica.flush({...informe([fila({ estado: 'verificada', producto: 'Nombre histórico' })]), version: 2});
  fixture.detectChanges();
  expect(view.querySelector('.contexto-informe')?.textContent).toContain('Versión 2');
  expect(view.querySelector('tbody')?.textContent).toContain('Verificada');
  expect(view.querySelector('a[href="/poas/plan/ejecucion"]')).toBeNull();
  expect(component.productos()).toEqual([['producto', 'Nombre histórico']]);
  component.restablecer();
  http.expectOne(r => !r.params.has('version') && !r.params.has('estado')).flush(informe([fila({})]));
  fixture.detectChanges();
  expect(view.querySelector('a[href="/poas/plan/ejecucion"]')).not.toBeNull();
  http.verify();
});

it('descarta la versión del año anterior al cambiar de expediente', () => {
  const {component, http} = preparar();
  http.expectOne(r => r.url === '/api/v1/poas/informe').flush(informe([fila({})]));
  component.version = '1'; component.anio = 2027; component.consultar();
  const request = http.expectOne(r => r.params.get('anio') === '2027');
  expect(request.request.params.has('version')).toBe(false);
  request.flush({...informe([]), anio: 2027, version: null, versiones: []});
  expect(component.version).toBe('');
  expect(component.opciones()?.versiones).toEqual([]);
  http.verify();
});

it('separa dos ejes con la misma unidad en el detalle histórico y el consolidado', () => {
  const {fixture, component, http} = preparar();
  const datos = informe([fila({ejeId: 'a', eje: 'Atención'}), fila({actividadId: 'b', ejeId: 'b', eje: 'Tecnología'})]);
  http.expectOne(r => r.url === '/api/v1/poas/informe').flush(datos);
  fixture.detectChanges();
  const view: HTMLElement = fixture.nativeElement;
  expect(view.querySelector('#informe-agrupar option[value="eje"]')).not.toBeNull();
  component.version = '1';
  component.agruparPor = 'eje';
  component.consultar();
  const grupo = datos.areas[0].grupos[0];
  const grupos = grupo.resultados!.map(r => ({...grupo, actividades: 1, resultados: [r],
    dimension: {clave: r.ejeId, nombre: r.eje!}}));
  http.expectOne(r => r.params.get('version') === '1' && r.params.get('agruparPor') === 'eje')
    .flush({...datos, version: 1, areas: [{...datos.areas[0], grupos}],
      institucion: {grupos: grupos.map(g => ({...g, resultados: null}))}});
  fixture.detectChanges();
  for (const selector of ['.cabecera-grupo h3', '.linea-institucional strong']) {
    const nombres = Array.from(view.querySelectorAll(selector), e => e.textContent!.trim());
    expect(nombres).toHaveLength(2);
    expect(nombres[0]).toContain('Atención');
    expect(nombres[1]).toContain('Tecnología');
  }
  component.restablecer();
  http.expectOne(r => !r.params.has('agruparPor') && !r.params.has('version')).flush(datos);
  http.verify();
});

it('plegar los criterios mantiene la selección y no vuelve a consultar', () => {
  const {fixture, component, http} = preparar();
  http.expectOne(r => r.url.endsWith('/informe')).flush(informe([fila({})]));
  fixture.detectChanges();
  const button = fixture.nativeElement.querySelector('button[aria-controls]');
  expect(button?.type).toBe('button');
  const panel = fixture.nativeElement.querySelector('#' + button.getAttribute('aria-controls'));
  expect(panel.hidden).toBe(true);
  button.click();
  component.estado = 'pendiente';
  fixture.detectChanges();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(panel.hidden).toBe(false);
  button.click();
  fixture.detectChanges();
  expect(panel.hidden).toBe(true);
  expect(button.textContent).toContain('1 seleccionado');
  expect(component.estado).toBe('pendiente');
  http.verify();
});

it('al volver vuelve a consultar las opciones del rol antes de aplicar el producto', () => {
  const {fixture, component, http} = preparar();
  http.expectOne(r => r.url.endsWith('/informe')).flush(informe([fila({})]));
  component.expandido = true;
  component.producto = 'producto';
  component.version = '2';
  component.trimestre = '1';
  fixture.destroy();
  const vuelta = TestBed.createComponent(PoaInforme);
  vuelta.detectChanges();
  http.expectOne(r => r.params.get('version') === '2' && !r.params.has('productoId')).flush(informe([fila({})]));
  http.expectOne(r => r.params.get('productoId') === 'producto' && r.params.get('trimestre') === '1').flush(informe([fila({})]));
  expect(vuelta.componentInstance.expandido).toBe(true);
  expect(vuelta.componentInstance.filas()).toHaveLength(1);
  http.verify();
});
