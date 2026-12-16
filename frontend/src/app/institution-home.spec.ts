import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { InstitutionHome } from './institution-home';
import { Session } from './auth/session';
import { PeiApi } from './pei/pei-api';

it('ofrece accesos de trabajo según módulos y responsabilidad', () => {
  TestBed.configureTestingModule({
    imports: [InstitutionHome],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PeiApi, useValue: { list: () => of([]) } },
    ],
  });
  const session = TestBed.inject(Session),
    http = TestBed.inject(HttpTestingController);
  const institucion = {
    id: 'a',
    nombre: 'Institución',
    rol: 'AnalistaPlanificacion',
    dependenciaId: null,
    modulos: { pei: true, poa: true },
  };
  session.active.set(institucion);
  const f = TestBed.createComponent(InstitutionHome);
  f.detectChanges();
  http.expectOne('/api/v1/bandeja').flush([]);
  http.expectOne('/api/v1/poas').flush([]);
  f.detectChanges();
  const enlaces = () =>
    Array.from(
      f.nativeElement.querySelectorAll('nav[aria-label="Accesos de trabajo"] a'),
      (n: any) => n.getAttribute('href'),
    );
  expect(enlaces()).toEqual(['/peis', '/poas', '/poas/informe']);
  session.active.set({ ...institucion, rol: 'AdministradorInstitucional' });
  f.detectChanges();
  http.expectOne('/api/v1/bandeja').flush([]);
  f.detectChanges();
  expect(enlaces()).toEqual(['/auditoria']);
  http.expectNone('/api/v1/poas');
  http.verify();
});
