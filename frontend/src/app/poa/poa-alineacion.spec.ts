import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Alineacion, PoaAlineacion } from './poa-alineacion';

const eje4 = { id: 'e4', nombre: 'Fortalecimiento y desarrollo organizacional', activo: true, orden: 4,
  objetivos: [{ id: 'o15', codigo: 'DIG-15', nombre: 'Gestión de calidad', activo: true }, { id: 'o16', codigo: 'DIG-16', nombre: 'Inactivo', activo: false }] };
const eje6 = { id: 'e6', nombre: 'Gestión de Tecnología, Información y Comunicación', activo: true, orden: 6, objetivos: [] };
const datos: Alineacion = {
  peiVersionId: 'v1', ejes: [eje4, eje6, { ...eje6, id: 'e7', nombre: 'Eje inactivo', activo: false, orden: 7 }],
  productos: [{
    productoId: 'p1', producto: 'Servicios en la nube', ejeDeclarado: 'Eje Estratégico 4: Desarrollo Y Fortalecimiento Organizacional',
    ejeId: null, objetivoId: null, resolucion: null, hallazgos: [{ codigo: 'sin_eje', detalle: 'El producto no tiene eje estratégico vinculado.' }],
    sugerencias: [{ ejeId: 'e4', nombre: eje4.nombre, motivo: 'mismas palabras en otro orden o forma · eje número 4' }],
    pendiente: true, historial: [],
  }],
};

function montar(opciones: { vincular?: boolean; resolver?: boolean; estado?: string }) {
  TestBed.configureTestingModule({ imports: [PoaAlineacion], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PoaAlineacion);
  fixture.componentRef.setInput('url', '/api/v1/poas/x');
  fixture.componentRef.setInput('productos', [{ id: 'p1', estado: opciones.estado ?? 'borrador' }]);
  fixture.componentRef.setInput('puedeVincular', !!opciones.vincular);
  fixture.componentRef.setInput('puedeResolver', !!opciones.resolver);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

it('no muestra nada en un POA autónomo', () => {
  const { fixture, http, el } = montar({ vincular: true, resolver: true });
  http.expectOne('/api/v1/poas/x/alineacion').flush({ peiVersionId: null, ejes: [], productos: [] });
  fixture.detectChanges();
  expect(el.querySelector('section')).toBeNull();
  http.verify();
});

it('sugiere el eje sin asignarlo y vincula solo con ejes y objetivos activos', () => {
  const { fixture, c, http, el } = montar({ vincular: true });
  http.expectOne('/api/v1/poas/x/alineacion').flush(datos);
  fixture.detectChanges();
  expect(el.textContent).toContain('Vínculo: sin eje');
  expect(el.textContent).toContain('Sugerencia (no asignada): Fortalecimiento y desarrollo organizacional');
  expect(c.f(datos.productos[0]).eje).toBe('');
  expect(el.querySelector('button[type=submit]')?.hasAttribute('disabled')).toBe(true);
  expect(c.activos().map((e) => e.id)).toEqual(['e4', 'e6']);
  expect(c.objetivosDe('e4').map((o) => o.codigo)).toEqual(['DIG-15']);
  expect(el.textContent).not.toContain('Registrar resolución');
  Object.assign(c.f(datos.productos[0]), { eje: 'e4', objetivo: 'o15' });
  c.vincular(datos.productos[0]);
  const req = http.expectOne('/api/v1/poas/x/alineacion/p1/vinculo');
  expect(req.request.body).toEqual({ ejeId: 'e4', objetivoId: 'o15' });
  req.flush({});
  http.expectOne('/api/v1/poas/x/alineacion').flush(datos);
  expect(c.f(datos.productos[0]).eje).toBe('');
  http.verify();
});

it('Planificación corrige con constancia y ve el error del servidor; un producto aprobado no se vincula', () => {
  const { fixture, c, http, el } = montar({ vincular: true, resolver: true, estado: 'aprobado_tecnico' });
  http.expectOne('/api/v1/poas/x/alineacion').flush(datos);
  fixture.detectChanges();
  expect(el.textContent).not.toContain('Vincular');
  Object.assign(c.f(datos.productos[0]), { decision: 'corregido', correcto: 'e4', objetivoCorrecto: '', motivo: '  Corresponde al eje 4. ' });
  c.resolver(datos.productos[0]);
  const req = http.expectOne('/api/v1/poas/x/alineacion/p1/resolucion');
  expect(req.request.body).toEqual({ resolucion: 'corregido', motivo: 'Corresponde al eje 4.', ejeId: 'e4', objetivoId: null });
  req.flush({ title: 'El producto no tiene hallazgos de alineación pendientes.' }, { status: 409, statusText: 'Conflict' });
  fixture.detectChanges();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('no tiene hallazgos');
  Object.assign(c.f(datos.productos[0]), { decision: 'incompatible', correcto: 'e4' });
  c.resolver(datos.productos[0]);
  expect(http.expectOne('/api/v1/poas/x/alineacion/p1/resolucion').request.body)
    .toEqual({ resolucion: 'incompatible', motivo: 'Corresponde al eje 4.', ejeId: null, objetivoId: null });
});
