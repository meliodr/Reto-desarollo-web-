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
    http.expectOne('/api/v1/administracion/accesos/miembros').flush([
      { emisor: 'https://idp.test', sujeto: 'persona-2', rol: 'AnalistaPlanificacion', activa: true },
    ]);
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    fixture.componentInstance.objetivo = '0';
    fixture.componentInstance.motivo = 'Fin de asignación';
    fixture.componentInstance.solicitar();
    const request = http.expectOne('/api/v1/administracion/accesos/solicitudes');
    expect(request.request.body).toEqual({
      objetivoEmisor: 'https://idp.test', objetivoSujeto: 'persona-2',
      operacion: 'deshabilitar', motivo: 'Fin de asignación',
    });
    request.flush({ id: 'solicitud-1' });
    http.expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    http.verify();
  });

  it('permite al superadministrador decidir una solicitud pendiente', () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set({ ...active, rol: 'SuperAdministrador' });
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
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
    http.verify();
  });

  it('no presenta acciones administrativas para otros roles', () => {
    TestBed.configureTestingModule({ imports: [Accesos], providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(Session).active.set({ ...active, rol: 'AnalistaPlanificacion' });
    const fixture = TestBed.createComponent(Accesos);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/v1/administracion/accesos/solicitudes').flush([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Solicitar un cambio');
    expect(fixture.nativeElement.textContent).not.toContain('Aprobar y aplicar');
  });
});
