import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Accesos } from './accesos';
import { Session } from '../auth/session';

const active = {
  id: '00000000-0000-0000-0000-000000000001', nombre: 'Institución A',
  rol: 'AdministradorInstitucional', dependenciaId: null,
  modulos: { pei: false, poa: false },
};

describe('administración de acceso', () => {
  it('solicita cambios solo para una membresía institucional que devolvió la API', () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set(active);
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/bandeja').flush([]);
    http.expectOne('/api/v1/organizacion').flush({ dependencias: [] });
    http.expectOne('/api/v1/administracion/accesos/miembros').flush([
      { emisor: 'https://idp.test', sujeto: 'persona-2', rol: 'AnalistaPlanificacion', activa: true, vinculoVigente: true },
    ]);
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    fixture.componentInstance.elegir('0');
    fixture.componentInstance.motivo = 'Fin de asignación';
    expect(fixture.componentInstance.valida).toBe(false);
    fixture.componentInstance.operacion = 'deshabilitar';
    fixture.componentInstance.solicitar();
    const request = http.expectOne('/api/v1/administracion/accesos/solicitudes');
    expect(request.request.body).toEqual({
      objetivoEmisor: 'https://idp.test', objetivoSujeto: 'persona-2',
      operacion: 'deshabilitar', motivo: 'Fin de asignación',
    });
    request.flush({ id: 'solicitud-1' });
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    fixture.componentInstance.elegir('0');
    fixture.componentInstance.operacion = 'modificar';
    fixture.componentInstance.motivo = 'Cambio de función';
    fixture.componentInstance.cambiarRol('Auditor');
    fixture.componentInstance.responsabilidad = 'Consulta de la bitácora';
    fixture.componentInstance.solicitar();
    const cambio = http.expectOne('/api/v1/administracion/accesos/solicitudes');
    expect(cambio.request.body).toMatchObject({
      operacion: 'modificar', rol: 'Auditor', dependenciaId: null, soloLectura: true,
      objetivoSujeto: 'persona-2', responsabilidad: 'Consulta de la bitácora',
    });
    cambio.flush({ id: 'solicitud-2' });
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    http.verify();
  });

  it('permite al superadministrador decidir una solicitud pendiente', () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set({ ...active, rol: 'SuperAdministrador' });
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/bandeja').flush([]);
    const pending = {
      id: 'sol-62', solicitanteEmisor: 'https://idp.test', solicitanteSujeto: 'admin',
      objetivoEmisor: 'https://idp.test', objetivoSujeto: 'persona-2', operacion: 'deshabilitar',
      estado: 'pendiente', motivo: 'Fin de asignación', observacion: null,
      creadaEn: '2026-12-17T12:00:00Z', decididaEn: null,
    };
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([pending]);
    fixture.detectChanges();
    fixture.componentInstance.decidir('sol-62', true, 'Aprobado');
    const decision = http.expectOne('/api/v1/administracion/accesos/solicitudes/sol-62/decision');
    expect(decision.request.body).toEqual({ aprobar: true, observacion: 'Aprobado' });
    decision.flush({ id: 'sol-62', estado: 'aprobada', accesoActualizado: true });
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    fixture.detectChanges();
    http.expectOne('/api/v1/bandeja').flush([]);
    http.verify();
  });

  it('propone alta y ámbito activos desde el directorio y consulta la segunda página', async () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set(active);
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const ruta = '/api/v1/administracion/accesos/solicitudes';
    http.expectOne('/api/v1/bandeja').flush([]);
    http.expectOne('/api/v1/organizacion').flush({ dependencias: [
      { id: 'a', nombre: 'Planificación', activa: true },
      { id: 'b', nombre: 'Archivada', activa: false },
    ] });
    http.expectOne('/api/v1/administracion/accesos/miembros').flush([
      { emisor: 'idp', sujeto: 'nueva', nombre: 'Ada', rol: null, activa: false, dependenciaLaboralId: 'a', vinculoVigente: true },
    ]);
    http.expectOne(ruta).flush([], { headers: { 'X-Hay-Mas': 'true' } });
    const c = fixture.componentInstance;
    expect(c.hayMas()).toBe(true);
    c.cargarSolicitudes(2);
    http.expectOne(ruta + '?pagina=2').flush([]);
    expect(c.hayMas()).toBe(false);
    expect(c.pagina()).toBe(2);
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('details');
    panel.open = true;
    panel.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    http.expectOne('/api/v1/organizacion/directorio').flush([
      { emisor: 'idp', sujeto: 'nueva', nombre: 'Ada', activo: true },
    ]);
    fixture.detectChanges();
    const boton = panel.querySelector('button');
    expect(boton.textContent).toContain('Solicitar creación de perfil');
    boton.click();
    fixture.detectChanges();
    expect(c.operacion).toBe('asignar');
    expect(c.rol).toBe('');
    await fixture.whenStable();
    const rol = fixture.nativeElement.querySelector('#rol');
    rol.value = 'DirectorArea';
    rol.dispatchEvent(new Event('change'));
    c.motivo = 'Alta de personal';
    c.responsabilidad = 'Revisión';
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#area').textContent).not.toContain('Archivada');
    c.solicitar();
    const alta = http.expectOne(ruta);
    expect(alta.request.body).toEqual({
      objetivoEmisor: 'idp', objetivoSujeto: 'nueva', operacion: 'asignar',
      motivo: c.motivo, responsabilidad: c.responsabilidad, rol: 'DirectorArea', dependenciaId: 'a',
      permisoPei: true, permisoPoa: true, soloLectura: false,
    });
    alta.flush({ id: 'alta' });
    http.expectOne(ruta).flush([]);
    expect(c.pagina()).toBe(1);
    http.verify();
  });

  it('solo muestra el directorio de la institución activa y lo vacía al cambiar de contexto', () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const session = TestBed.inject(Session);
    session.active.set({ ...active, rol: 'SuperAdministrador' });
    const fixture = TestBed.createComponent(Accesos);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/v1/bandeja').flush([]);
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    const panel = fixture.nativeElement.querySelector('details');
    panel.open = true;
    panel.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    http.expectOne('/api/v1/organizacion/directorio').flush([
      { emisor: 'idp', sujeto: '3', nombre: 'Luz Gómez', activo: true, centroCosto: 'CC-101' },
    ]);
    fixture.detectChanges();
    expect(panel.textContent).toContain('Luz Gómez');
    session.active.set(null);
    fixture.detectChanges();
    fixture.detectChanges();
    expect(panel.textContent).not.toContain('Luz Gómez');
    http.verify();
  });

  it('no presenta acciones administrativas para otros roles', () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set({ ...active, rol: 'AnalistaPlanificacion' });
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectNone('/api/v1/administracion/accesos/solicitudes');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Solicitar un cambio');
    expect(fixture.nativeElement.textContent).not.toContain('Aprobar y aplicar');
  });
  it('elige la cuenta autorizada del directorio sin confundir personas con el mismo nombre', async () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set(active);
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const base = '/api/v1/administracion/accesos/';
    http.expectOne('/api/v1/bandeja').flush([]);
    http.expectOne('/api/v1/organizacion').flush({ dependencias: [] });
    const persona = { nombre: 'Eva', emisor: 'local', sujeto: '12', activo: true };
    http.expectOne(base + 'miembros').flush([{ ...persona, sujeto: '11' }, persona]);
    http.expectOne(base + 'solicitudes').flush([]);
    const panel = fixture.nativeElement.querySelector('details');
    panel.open = true;
    panel.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    http.expectOne('/api/v1/organizacion/directorio').flush([{ ...persona, emisor: 'otro' }, persona]);
    fixture.detectChanges();
    const botones = panel.querySelectorAll('button');
    expect(botones).toHaveLength(1);
    botones[0].click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('#cuenta').value).toBe('1');
    http.verify();
  });
});
