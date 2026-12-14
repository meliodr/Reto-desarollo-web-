import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CambioParticipacion, ParticipanteVigente, PoaCambiosParticipacion } from './poa-cambios-participacion';

const ana = { emisor: 'http://idp', sujeto: 'ana' };
const luis = { emisor: 'http://idp', sujeto: 'luis' };
const vigente: ParticipanteVigente = { actividadId: 'a1', versionId: 'v1', persona: ana, avanzar: true, evidenciar: false, responsabilidad: 'Instalar', activa: true };
const cambio: CambioParticipacion = {
  id: 'c1', productoId: 'p1', versionId: 'v1', tipo: 'sustituir', entrante: luis, saliente: ana, unidadOrigenId: 'u2',
  requiereConformidad: true, responsabilidad: 'Configurar', avanzar: true, evidenciar: true, actividades: ['a1'],
  justificacion: 'Traslado de Ana', estado: 'presentada', solicitante: 'resp', presentadaEn: '2026-12-14T00:00:00Z',
  conformidad: null, decididaPor: null, decididaEn: null, motivo: null,
};

function montar(opciones: { cambios?: CambioParticipacion[]; solicitar?: boolean; decidir?: boolean }) {
  TestBed.configureTestingModule({ imports: [PoaCambiosParticipacion], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PoaCambiosParticipacion);
  const ref = fixture.componentRef;
  ref.setInput('url', '/api/v1/poas/x'); ref.setInput('productoId', 'p1'); ref.setInput('producto', 'Infraestructura');
  ref.setInput('actividades', [{ id: 'a1', nombre: 'Instalar servidores' }, { id: 'a2', nombre: 'Respaldos' }]);
  ref.setInput('cambios', opciones.cambios ?? []); ref.setInput('participantes', [vigente, { ...vigente, actividadId: 'otro', persona: luis }]);
  ref.setInput('involucrados', [ana, luis]); ref.setInput('unidades', [{ id: 'u1', nombre: 'Tecnología' }, { id: 'u2', nombre: 'Archivo' }]);
  ref.setInput('puedeSolicitar', !!opciones.solicitar); ref.setInput('puedeDecidir', !!opciones.decidir);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

it('solicita un retiro solo con la persona saliente y las actividades elegidas', () => {
  const { c, http } = montar({ solicitar: true });
  expect(c.personasVigentes()).toEqual([ana]);
  c.tipo = 'retirar'; c.saliente = c.clave(ana); c.alternar('a1'); c.justificacion = ' Cambio de funciones ';
  c.solicitar();
  const req = http.expectOne('/api/v1/poas/x/participaciones/cambios');
  expect(req.request.body).toEqual({ productoId: 'p1', tipo: 'retirar', entrante: null, saliente: ana, unidadOrigenId: null,
    responsabilidad: null, avanzar: false, evidenciar: false, actividades: ['a1'], justificacion: 'Cambio de funciones' });
  req.flush({ id: 'c9', estado: 'presentada' }, { status: 201, statusText: 'Created' });
  expect(c.seleccion.size).toBe(0);
  http.verify();
});

it('muestra la conformidad pendiente y permite al Director aplicar o rechazar con motivo', () => {
  const { fixture, c, http, el } = montar({ cambios: [cambio, { ...cambio, id: 'otro-producto', productoId: 'p2' }], decidir: true });
  expect(el.textContent).toContain('Sale: ana');
  expect(el.textContent).toContain('Entra: luis · Configurar');
  expect(el.textContent).toContain('Unidad de procedencia: Archivo · falta la conformidad de su Director');
  expect(el.querySelectorAll('article').length).toBe(1);
  expect(el.querySelector('form')).toBeNull();
  c.decidir(cambio, false, '  Sin respaldo ');
  const req = http.expectOne('/api/v1/poas/x/participaciones/cambios/c1/decision');
  expect(req.request.body).toEqual({ aplicar: false, motivo: 'Sin respaldo' });
  req.flush({ title: 'Falta la conformidad de la unidad de procedencia, o fue denegada.' }, { status: 409, statusText: 'Conflict' });
  fixture.detectChanges();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Falta la conformidad');
  http.verify();
});
