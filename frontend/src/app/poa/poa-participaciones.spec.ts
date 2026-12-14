import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Participacion, PoaParticipaciones } from './poa-participaciones';

const persona = { emisor: 'http://idp', sujeto: 'persona-1' };
const propuesta: Participacion = {
  id: 'p1', actividadId: 'a1', persona, responsabilidad: 'Instalar servidores', avanzar: true, evidenciar: false,
  estado: 'propuesta', propuestaPor: 'responsable', propuestaEn: '2026-12-14T00:00:00Z', decididaPor: null, decididaEn: null,
};

function montar(participaciones: Participacion[], editable: boolean) {
  TestBed.configureTestingModule({ imports: [PoaParticipaciones], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PoaParticipaciones);
  const ref = fixture.componentRef;
  ref.setInput('url', '/api/v1/poas/x'); ref.setInput('etag', '"x-r3"'); ref.setInput('actividadId', 'a1');
  ref.setInput('actividad', 'Instalar'); ref.setInput('participaciones', participaciones);
  ref.setInput('involucrados', [persona]); ref.setInput('editable', editable);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

it('propone una persona con su responsabilidad y atribuciones, enviando la revisión vigente', () => {
  const { fixture, http, el } = montar([], true);
  const emitidos: string[] = [];
  fixture.componentInstance.cambiada.subscribe((m) => emitidos.push(m));
  fixture.componentInstance.persona = fixture.componentInstance.clave(persona);
  fixture.componentInstance.responsabilidad = '  Instalar servidores  ';
  fixture.componentInstance.avanzar = true;
  fixture.componentInstance.proponer();
  const req = http.expectOne('/api/v1/poas/x/participaciones');
  expect(req.request.headers.get('If-Match')).toBe('"x-r3"');
  expect(req.request.body).toEqual({ actividadId: 'a1', ...persona, responsabilidad: 'Instalar servidores', avanzar: true, evidenciar: false });
  req.flush({ id: 'p1', estado: 'propuesta' }, { status: 201, statusText: 'Created' });
  expect(emitidos).toEqual(['Involucrado propuesto.']);
  expect(el.textContent).toContain('Sin involucrados propuestos.');
  http.verify();
});

it('distingue propuesta de autorizada, oculta las retiradas y no permite editar fuera de formulación', () => {
  const autorizada = { ...propuesta, id: 'p2', persona: { emisor: 'http://idp', sujeto: 'persona-2' }, estado: 'autorizada' as const, decididaPor: 'director', decididaEn: '2026-12-14T01:00:00Z' };
  const retirada = { ...propuesta, id: 'p3', estado: 'retirada' as const, decididaPor: 'responsable', decididaEn: '2026-12-14T02:00:00Z' };
  const otra = { ...propuesta, id: 'p4', actividadId: 'otra' };
  const { el, http } = montar([propuesta, autorizada, retirada, otra], false);
  expect(el.textContent).toContain('Propuesta, pendiente de autorización del Director de Área');
  expect(el.textContent).toContain('Autorizada por el Director de Área');
  expect(el.textContent).toContain('1 propuesta(s) retirada(s) conservadas en el historial.');
  expect(el.querySelectorAll('li').length).toBe(2);
  expect(el.querySelector('form')).toBeNull();
  expect(el.querySelector('button')).toBeNull();
  http.verify();
});

it('muestra el motivo del rechazo de la API sin perder la propuesta escrita', () => {
  const { fixture, http, el } = montar([], true);
  const c = fixture.componentInstance;
  c.persona = c.clave(persona); c.responsabilidad = 'Revisar';
  c.proponer();
  http.expectOne('/api/v1/poas/x/participaciones').flush(
    { title: 'La persona ya tiene una propuesta vigente en esta actividad.' }, { status: 409, statusText: 'Conflict' });
  fixture.detectChanges();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('ya tiene una propuesta vigente');
  expect(c.responsabilidad).toBe('Revisar');
  http.verify();
});
