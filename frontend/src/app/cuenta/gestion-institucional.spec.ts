import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '../auth/session';
import { BandejaService } from './bandeja';
import { GestionInstitucional } from './gestion-institucional';

const catalogos = '/api/v1/administracion/catalogos';
const registro = '/api/v1/administracion/instituciones';
const institucion = {
  id: 'a',
  nombre: 'Sede A',
  rol: 'SuperAdministrador',
  dependenciaId: null,
  modulos: { pei: true, poa: true },
};
const datos = {
  actual: {
    id: 'a',
    nombre: 'Sede A',
    revision: 7,
    activa: true,
    vigente: true,
    suspendida: false,
    pei: true,
    poa: true,
    zona: 'UTC',
    motivo: 'Renovación',
    desde: null,
    hasta: null,
  },
  disponibles: [{ id: 'b', nombre: 'Sede B' }],
};
const unidad = {
  tipo: 'unidad',
  codigo: 'lote',
  nombre: 'Lote',
  valor: null,
  revision: 2,
  activo: true,
} as const;
const solicitud = {
  ...unidad,
  activo: false,
  anterior: unidad,
  id: 'x',
  estado: 'pendiente',
  solicitante: 'administrador',
  motivo: 'Sin uso',
  creadaEn: '2026-01-02T03:04:00Z',
};

function preparar(rol: string, estado = 'pendiente', soloLectura = false) {
  TestBed.configureTestingModule({
    imports: [GestionInstitucional],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: BandejaService, useValue: { recargar() {} } },
    ],
  });
  const session = TestBed.inject(Session);
  session.active.set({ ...institucion, rol, soloLectura });
  const fixture = TestBed.createComponent(GestionInstitucional);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(catalogos).flush({ valores: [unidad], solicitudes: [{ ...solicitud, estado }] });
  if (rol === 'SuperAdministrador') http.expectOne(registro).flush(datos);
  fixture.detectChanges();
  return { fixture, http, session, componente: fixture.componentInstance };
}

describe('Gestión institucional', () => {
  it('crea una plantilla sin clonar empleados y bloquea áreas repetidas', () => {
    const { componente, http } = preparar('SuperAdministrador');
    componente.registro.set({ ...datos, administradores: [{ sujeto: 'admin', nombre: 'Ana' }] });
    componente.nombreNuevo = ' Aurora ';
    componente.administrador = 'admin';
    componente.areas = 'Tecnología\n tecnología ';
    componente.crearGenerica();
    expect(componente.error()).toContain('repetir');
    http.expectNone(registro + '/generica');
    componente.areas = ' Tecnología \n Finanzas ';
    componente.crearGenerica();
    const req = http.expectOne({ method: 'POST', url: registro + '/generica' });
    expect(req.request.body).toEqual({ nombre: 'Aurora', administrador: 'admin', areas: ['Tecnología', 'Finanzas'] });
    req.flush({ id: 'c', revision: 1 });
    http.expectOne(registro).flush(datos);
    http.expectOne('/api/v1/sesion').flush({ instituciones: [institucion] });
    expect(componente.nombreNuevo).toBe('');
    http.verify();
  });

  it('registra desde el directorio y actualiza las membresías desde la sesión', () => {
    const { fixture, http, session, componente } = preparar('SuperAdministrador');
    expect(fixture.nativeElement.textContent).toContain('Registrar · Sede B');
    expect(fixture.nativeElement.textContent).not.toContain('Aprobar y aplicar');
    componente.seleccionar('b');
    const alta = componente.configuracion!;
    alta.motivo = 'Nueva sede';
    componente.guardar(alta);
    const peticion = http.expectOne({ url: registro, method: 'POST' });
    expect(peticion.request.body).toEqual({
      id: 'b',
      revision: 0,
      activa: false,
      pei: false,
      poa: false,
      suspendida: false,
      zona: 'America/Santo_Domingo',
      motivo: 'Nueva sede',
      desde: null,
      hasta: null,
    });
    peticion.flush({ id: 'b', revision: 1 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sede B');
    expect(fixture.nativeElement.querySelector('[name=institucion]')).toBeNull();
    http.expectOne(registro).flush({ ...datos, disponibles: [] });
    http
      .expectOne('/api/v1/sesion')
      .flush({ instituciones: [institucion, { ...institucion, id: 'b' }] });
    expect(session.institutions().map((i) => i.id)).toEqual(['a', 'b']);
    expect(session.active()?.id).toBe('a');
    http.verify();
  });

  it('conserva la revisión y el formulario ante un conflicto de configuración', () => {
    const { http, componente } = preparar('SuperAdministrador');
    const cambio = componente.configuracion!;
    cambio.poa = false;
    cambio.motivo = 'Solo PEI';
    componente.guardar(cambio);
    const edicion = http.expectOne({ url: registro, method: 'PUT' });
    expect(edicion.request.body).toMatchObject({ id: 'a', revision: 7, poa: false });
    edicion.flush({ title: 'Revisión superada' }, { status: 409, statusText: 'Conflict' });
    expect(componente.error()).toBe('Revisión superada');
    expect(componente.configuracion?.motivo).toBe('Solo PEI');
    http.verify();
  });

  it('propone una baja sin modificar el valor visible antes de su aprobación', () => {
    const { fixture, http, componente } = preparar('AdministradorInstitucional');
    const boton = fixture.nativeElement.querySelector('li button') as HTMLButtonElement;
    boton.click();
    componente.propuesta.activo = false;
    componente.motivo = 'Fin de la actividad';
    componente.proponer();
    const peticion = http.expectOne({ url: catalogos, method: 'POST' });
    expect(peticion.request.body).toEqual({
      ...unidad,
      activo: false,
      motivo: 'Fin de la actividad',
    });
    expect(componente.catalogo()!.valores[0].activo).toBe(true);
    peticion.flush({ id: 'x', estado: 'pendiente' });
    http.expectOne(catalogos).flush({ valores: [unidad], solicitudes: [solicitud] });
    http.verify();
  });

  it('separa la consulta de la decisión del Superadministrador', () => {
    const { fixture, http, componente } = preparar('DirectorPlanificacion');
    expect(fixture.nativeElement.textContent).toContain('Registrar consulta');
    expect(fixture.nativeElement.textContent).not.toContain('Aprobar y aplicar');
    componente.resolver('x', ' Conforme ');
    const consulta = http.expectOne(catalogos + '/x/consulta');
    expect(consulta.request.body).toEqual({ comentario: 'Conforme' });
    consulta.flush({ estado: 'consultada' });
    http.expectOne(catalogos).flush({ valores: [unidad], solicitudes: [] });
    http.verify();
  });

  it('habilita la decisión solo después de la consulta', () => {
    const { fixture, http, componente } = preparar('SuperAdministrador', 'consultada');
    expect(fixture.nativeElement.textContent).toContain('Aprobar y aplicar');
    componente.resolver('x', 'Falta justificación', false);
    const decision = http.expectOne(catalogos + '/x/decision');
    expect(decision.request.body).toEqual({ comentario: 'Falta justificación', aprobar: false });
    decision.flush({ estado: 'rechazada' });
    http.expectOne(catalogos).flush({ valores: [unidad], solicitudes: [] });
    http.verify();
  });

  it('expone la historia sin formularios al auditor', () => {
    const { fixture, http } = preparar('Auditor');
    expect(fixture.nativeElement.textContent).toContain('Antes · Lote');
    expect(fixture.nativeElement.querySelector('form, textarea')).toBeNull();
    http.verify();
  });

  it('respeta la restricción de solo lectura', () => {
    const { fixture, http, componente } = preparar('AdministradorInstitucional', 'pendiente', true);
    expect(fixture.nativeElement.querySelector('form, textarea')).toBeNull();
    componente.proponer();
    http.verify();
  });
});
