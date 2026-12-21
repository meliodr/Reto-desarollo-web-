import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Session } from '../auth/session';
import { TestBed } from '@angular/core/testing';
import { ActividadOficial, Modificacion, PoaModificaciones } from './poa-modificaciones';

const ana = { emisor: 'http://idp', sujeto: 'ana' };
const meses = (valores: Record<number, string>) => Array.from({ length: 12 }, (_, i) => valores[i] ?? null);
const a1: ActividadOficial = { id: 'a1', productoId: 'p1', nombre: 'Atender solicitudes', meta: '6', unidad: 'unidad', inicio: '2318-01-01',
  fin: '2318-12-31', responsable: ana, meses: meses({ 0: '1', 3: '2', 4: '3' }), regla: 'acumulativa' };
const a2: ActividadOficial = { ...a1, id: 'a2', nombre: 'Encuesta', meta: '1', meses: meses({ 6: '1' }) };
const modificacion: Modificacion = {
  id: 'm1', productoId: 'p1', producto: 'Mesa de ayuda', versionBase: { id: 'v1', numero: 1 }, ventana: '2318-04-01',
  actividades: [{ ...a1, meta: '8', meses: meses({ 0: '1', 3: '2', 4: '5' }) }, { ...a1, id: 'n1', nombre: 'Base de conocimiento', nueva: true }],
  justificacion: 'Reemplazar la encuesta', estado: 'presentada', solicitante: ana, propia: false, presentadaEn: '2026-12-14T00:00:00Z',
  actualizadaEn: '2026-12-14T00:00:00Z', decisiones: [], versionResultante: null,
};

function montar(opciones: { version?: string; modificaciones?: Modificacion[]; rol?: string; solicitar?: boolean }) {
  TestBed.configureTestingModule({ imports: [PoaModificaciones], providers: [provideHttpClient(), provideHttpClientTesting()] });
  if (opciones.version) {
    const session = TestBed.inject(Session);
    session.active.set({id: 'inst', nombre: 'Institución', rol: 'ResponsableArea', dependenciaId: 'area', modulos: {pei: false, poa: true}});
    vi.spyOn(session, 'draftScope').mockReturnValue(['issuer', 'responsable', 'inst']);
  }
  const fixture = TestBed.createComponent(PoaModificaciones);
  const ref = fixture.componentRef;
  ref.setInput('versionId', opciones.version ?? null);
  ref.setInput('url', '/api/v1/poas/x'); ref.setInput('productoId', 'p1'); ref.setInput('producto', 'Mesa de ayuda');
  ref.setInput('anio', 2318); ref.setInput('actividades', [a1, a2, { ...a2, id: 'otro', productoId: 'p2' }]);
  ref.setInput('modificaciones', opciones.modificaciones ?? []); ref.setInput('unidadesMedida', [{ codigo: 'unidad', nombre: 'Unidad' }]);
  ref.setInput('responsables', [ana]); ref.setInput('rol', opciones.rol); ref.setInput('puedeSolicitar', !!opciones.solicitar);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

it('presenta una modificación con las actividades vigentes editadas, una nueva y una excluida', () => {
  const { c, http } = montar({ solicitar: true });
  c.preparar();
  expect(c.borrador().map((a) => a.id)).toEqual(['a1', 'a2']);
  c.ventana = '2318-04-01';
  c.borrador.update(([x, y]) => [{ ...x, meta: '8', meses: meses({ 0: '1', 3: '2', 4: '5' }) }, { ...y, excluir: true }]);
  c.agregar();
  c.borrador.update((b) => b.map((a) => (a.nueva ? { ...a, nombre: 'Base de conocimiento', meta: '1', unidad: 'unidad',
    responsableKey: c.clave(ana), meses: meses({ 7: ' 1 ' }) } : a)));
  c.justificacion = '  Reemplazar la encuesta  ';
  c.enviar();
  const req = http.expectOne('/api/v1/poas/x/modificaciones');
  expect(req.request.method).toBe('POST');
  const cuerpo = req.request.body;
  expect([cuerpo.productoId, cuerpo.ventana, cuerpo.justificacion]).toEqual(['p1', '2318-04-01', 'Reemplazar la encuesta']);
  expect(cuerpo.actividades.map((a: { id: string }) => a.id)).not.toContain('a2');
  expect(cuerpo.actividades[0]).toEqual({ id: 'a1', nombre: 'Atender solicitudes', meta: '8', unidad: 'unidad', responsable: ana,
    inicio: '2318-01-01', fin: '2318-12-31', meses: meses({ 0: '1', 3: '2', 4: '5' }), regla: 'acumulativa' });
  expect(cuerpo.actividades[1].meses[7]).toBe('1');
  req.flush({ id: 'm1', estado: 'presentada' }, { status: 201, statusText: 'Created' });
  expect(c.borrador()).toEqual([]);
  http.verify();
});

it('muestra la propuesta y ofrece al Director de Área remitir, observar o rechazar', () => {
  const { fixture, c, http, el } = montar({ modificaciones: [modificacion, { ...modificacion, id: 'm2', productoId: 'p2' }], rol: 'DirectorArea' });
  expect(el.querySelectorAll('article').length).toBe(1);
  expect(el.textContent).toContain('En revisión de Área · ventana 2318-04-01 · sobre la versión 1');
  expect(el.textContent).toContain('Nueva: Base de conocimiento');
  expect(el.textContent).toContain('Excluye: Encuesta');
  expect([...el.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Remitir a Planificación', 'Observar', 'Rechazar']);
  c.decidir(modificacion, 'observar', '  Detallar el alcance ');
  const req = http.expectOne('/api/v1/poas/x/modificaciones/m1/decision');
  expect(req.request.body).toEqual({ accion: 'observar', motivo: 'Detallar el alcance' });
  req.flush({ title: 'La solicitud no está en la etapa que corresponde a esta decisión.' }, { status: 409, statusText: 'Conflict' });
  fixture.detectChanges();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('no está en la etapa');
  http.verify();
});

it('permite al solicitante actualizar su propuesta observada sobre la planificación vigente', () => {
  const observada = { ...modificacion, estado: 'observada' as const, propia: true,
    decisiones: [{ estado: 'observada', motivo: 'Detallar', fecha: '2026-12-14T01:00:00Z', sujeto: 'director' }] };
  const { c, http, el } = montar({ modificaciones: [observada], rol: 'ResponsableArea', solicitar: true });
  expect(el.textContent).toContain('Observada · 2026-12-14 · Detallar');
  c.editar(observada);
  expect(c.borrador().map((a) => [a.id, a.excluir])).toEqual([['a1', false], ['n1', false], ['a2', true]]);
  c.enviar();
  const req = http.expectOne('/api/v1/poas/x/modificaciones/m1');
  expect(req.request.method).toBe('PUT');
  expect(req.request.body.ventana).toBe('2318-04-01');
  expect(req.request.body.actividades.map((a: { id: string }) => a.id)).toEqual(['a1', 'n1']);
  req.flush({ id: 'm1', estado: 'presentada' });
  expect(c.editando()).toBeNull();
  http.verify();
});

it('recupera sin enviar y conserva la modificación si cambió la versión oficial', async () => {
  sessionStorage.clear();
  const inicial = montar({solicitar: true, version: 'v1'});
  inicial.c.preparar();
  inicial.fixture.detectChanges();
  await inicial.fixture.whenStable();
  const campo = inicial.el.querySelector<HTMLTextAreaElement>('#just-mod-p1')!;
  campo.value = 'Guardar los aportes de enero';
  campo.dispatchEvent(new Event('input', {bubbles: true}));
  inicial.fixture.destroy();
  TestBed.resetTestingModule();
  const recuperada = montar({solicitar: true, version: 'v2'});
  expect(recuperada.c.justificacion).toBe('Guardar los aportes de enero');
  expect(recuperada.c.conflictoLocal()).toContain('cambió de versión');
  recuperada.c.enviar();
  recuperada.http.verify();
  recuperada.c.cancelar();
  expect(sessionStorage.length).toBe(0);
});

it('mantiene la edición observada tras un envío incierto y la elimina al confirmar', () => {
  sessionStorage.clear();
  const propia = {...modificacion, propia: true, estado: 'observada' as const};
  const opciones = {solicitar: true, version: 'v1', modificaciones: [propia]};
  const inicial = montar(opciones);
  inicial.c.editar(propia);
  inicial.c.justificacion = 'Corregir la cantidad';
  inicial.c.enviar();
  inicial.http.expectOne('/api/v1/poas/x/modificaciones/m1').error(new ProgressEvent('error'));
  inicial.fixture.destroy();
  TestBed.resetTestingModule();
  const recuperada = montar(opciones);
  expect(recuperada.c.local?.mensaje()).toContain('sin confirmación');
  expect(recuperada.c.editando()?.id).toBe('m1');
  recuperada.http.verify();
  recuperada.c.enviar();
  const solicitud = recuperada.http.expectOne('/api/v1/poas/x/modificaciones/m1');
  expect(solicitud.request.method).toBe('PUT');
  expect(solicitud.request.body.justificacion).toBe('Corregir la cantidad');
  solicitud.flush({estado: 'presentada'});
  expect(sessionStorage.length).toBe(0);
});
