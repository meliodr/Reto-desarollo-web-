import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Descarte, PoaDescartes } from './poa-descartes';
import { Session } from '../auth/session';

const descarte: Descarte = {
  id: 'd1', productoId: 'p1', producto: 'Mesa de ayuda', versionBase: { id: 'v4', numero: 4 }, ventana: '2318-04-01',
  motivo: 'Pasa a un proveedor externo', evidencia: { tipo: 'acta', referencia: 'Acta 07-2318', tieneArchivo: true },
  resumen: {
    actividades: [{ id: 'a1', nombre: 'Atender solicitudes', unidad: 'unidad', meta: 8, reconocido: 0, enRevision: 3, pendiente: 5, situacion: 'parcial' }],
    metasAfectadas: { unidad: 5 },
  },
  estado: 'presentada', propia: false, presentadaEn: '2026-12-14T00:00:00Z', decisiones: [], versionPoa: null,
};

function montar(opciones: { descartes?: Descarte[]; solicitar?: boolean; resolver?: boolean; recuperar?: boolean; version?: string }) {
  TestBed.configureTestingModule({ imports: [PoaDescartes], providers: [provideHttpClient(), provideHttpClientTesting()] });
  if (opciones.recuperar) {
    const session = TestBed.inject(Session);
    session.active.set({id: 'inst', nombre: 'Institución', rol: 'ResponsableArea', dependenciaId: null, modulos: {pei: false, poa: true}});
    vi.spyOn(session, 'draftScope').mockReturnValue(['issuer', 'responsable', 'inst']);
  }
  const fixture = TestBed.createComponent(PoaDescartes);
  const ref = fixture.componentRef;
  ref.setInput('url', '/api/v1/poas/x'); ref.setInput('productoId', 'p1'); ref.setInput('producto', 'Mesa de ayuda');
  ref.setInput('anio', 2318); ref.setInput('descartes', opciones.descartes ?? []);
  ref.setInput('versionId', opciones.version ?? null);
  ref.setInput('puedeSolicitar', !!opciones.solicitar); ref.setInput('puedeResolver', !!opciones.resolver);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

it('presenta el descarte con la evidencia de la decisión y sin adjunto para una URL', () => {
  const { c, http } = montar({ solicitar: true });
  c.ventana = '2318-04-01'; c.motivo = '  Pasa a un proveedor externo '; c.tipo = 'url'; c.referencia = ' https://intranet/acta-07 ';
  c.archivo = 'JVBERi0x';
  c.solicitar();
  const req = http.expectOne('/api/v1/poas/x/descartes');
  expect(req.request.body).toEqual({ productoId: 'p1', ventana: '2318-04-01', motivo: 'Pasa a un proveedor externo',
    evidencia: { tipo: 'url', referencia: 'https://intranet/acta-07', archivo: null } });
  req.flush({ id: 'd1', estado: 'presentada' }, { status: 201, statusText: 'Created' });
  expect([c.motivo, c.referencia, c.archivo]).toEqual(['', '', null]);
  http.verify();
});

it('muestra el resumen de ejecución y permite a Planificación aplicar o rechazar; oculta el formulario en trámite', () => {
  const { fixture, c, http, el } = montar({ descartes: [descarte, { ...descarte, id: 'd2', productoId: 'p2' }], solicitar: true, resolver: true });
  expect(el.querySelectorAll('article').length).toBe(1);
  expect(el.textContent).toContain('Atender solicitudes · ejecución parcial · meta 8 unidad, reconocido 0');
  expect(el.textContent).toContain('Metas afectadas: 5 unidad');
  expect(el.querySelector('form')).toBeNull();
  c.decidir(descarte, 'rechazar', ' Falta la firma ');
  const req = http.expectOne('/api/v1/poas/x/descartes/d1/decision');
  expect(req.request.body).toEqual({ accion: 'rechazar', motivo: 'Falta la firma' });
  req.flush({ errors: { motivo: ['Indica el motivo del rechazo en hasta 1000 caracteres.'] } }, { status: 422, statusText: 'Unprocessable' });
  fixture.detectChanges();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Indica el motivo del rechazo');
  http.verify();
});

it('descarga el adjunto con la sesión, sin enlace directo', () => {
  const { c, http } = montar({ descartes: [descarte] });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  c.descargar(descarte);
  const req = http.expectOne('/api/v1/poas/x/descartes/d1/archivo');
  expect(req.request.responseType).toBe('blob');
  req.flush(new Blob(['acta']));
  expect(click).toHaveBeenCalled();
  click.mockRestore();
  http.verify();
});

it('recupera una solicitud tras desconexión, conserva el texto si la ventana cerró y nunca la presenta al cargar', () => {
  sessionStorage.clear();
  const primero = montar({solicitar: true, recuperar: true});
  primero.c.ventana = '2318-01-01'; primero.c.motivo = 'Continuar en otra unidad';
  primero.c.tipo = 'url'; primero.c.referencia = 'https://example.org/acta'; primero.c.recordar();
  primero.fixture.destroy(); TestBed.resetTestingModule();
  const {c, http, fixture} = montar({solicitar: true, recuperar: true});
  expect(c.motivo).toBe('Continuar en otra unidad'); expect(c.ventana).toBe('2318-01-01');
  http.expectNone(r => r.method === 'POST');
  expect(c.borradorLocal?.mensaje()).toContain('Aún no se ha enviado');
  c.solicitar();
  http.expectOne('/api/v1/poas/x/descartes').flush({title: 'La ventana de solicitudes está cerrada.'}, {status: 409, statusText: 'Conflict'});
  expect(c.motivo).toBe('Continuar en otra unidad'); expect(c.error()).toContain('ventana');
  fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('Cambios locales pendientes');
  expect(sessionStorage.getItem(sessionStorage.key(0)!)).toContain('Continuar en otra unidad');
  http.verify(); sessionStorage.clear();
});

it('exige recuperar el adjunto y revisar una versión cambiada antes de presentar un descarte recuperado', async () => {
  sessionStorage.clear();
  const primero = montar({solicitar: true, recuperar: true, version: 'v1'});
  primero.c.motivo = 'Descarte pendiente'; primero.c.tipo = 'pdf'; primero.c.referencia = 'Acta'; primero.c.archivo = 'JVBERg==';
  primero.c.recordar(); primero.fixture.destroy(); TestBed.resetTestingModule();
  const {c, fixture, http} = montar({solicitar: true, recuperar: true, version: 'v1'});
  expect(c.archivoPendiente()).toBe(true); expect(c.archivo).toBeNull();
  c.solicitar(); http.expectNone(r => r.method === 'POST');
  expect(c.error()).toContain('Vuelve a seleccionar');
  await c.elegir({target: {files: [{size: 4, arrayBuffer: async () => new Uint8Array([37,80,68,70]).buffer}]}} as unknown as Event);
  fixture.componentRef.setInput('versionId', 'v2'); fixture.detectChanges();
  const decision = vi.spyOn(window, 'confirm').mockReturnValue(false);
  c.solicitar(); http.expectNone(r => r.method === 'POST');
  expect(decision).toHaveBeenCalled(); expect(c.motivo).toBe('Descarte pendiente');
  decision.mockReturnValue(true); c.solicitar();
  const req = http.expectOne('/api/v1/poas/x/descartes'); expect(req.request.body.evidencia.archivo).toBe('JVBERg==');
  req.flush({id: 'd1'}, {status: 201, statusText: 'Created'});
  expect(c.borradorLocal?.mensaje()).toBe(''); expect(c.archivoPendiente()).toBe(false);
  http.verify(); decision.mockRestore(); sessionStorage.clear();
});
