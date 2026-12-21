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

it('distingue una bandeja sin respuesta de cero avisos y mantiene la selección del trimestre', () => {
  TestBed.configureTestingModule({
    imports: [InstitutionHome],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PeiApi, useValue: { list: () => of([]) } },
    ],
  });
  TestBed.inject(Session).active.set({
    id: 'a',
    nombre: 'Institución',
    rol: 'AnalistaPlanificacion',
    dependenciaId: null,
    modulos: { pei: true, poa: true },
  });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(InstitutionHome);
  const planes = [{ id: 'poa', estado: 'borrador', anio: f.componentInstance.year() }];
  f.detectChanges();
  http.expectOne('/api/v1/bandeja').flush(null, { status: 503, statusText: 'No disponible' });
  http.expectOne('/api/v1/poas').flush(planes);
  f.detectChanges();
  const avisos = () => f.nativeElement.querySelector('#kpi-avisos + strong').textContent.trim();
  expect(avisos()).toBe('—');
  expect(f.nativeElement.querySelector('.sin-resultados')).toBeTruthy();
  const trimestres = f.nativeElement.querySelectorAll('.plot button');
  expect(trimestres).toHaveLength(4);
  trimestres[1].click();
  f.detectChanges();
  expect(trimestres[1].getAttribute('aria-pressed')).toBe('true');
  f.nativeElement.querySelector('.inbox button').click();
  f.detectChanges();
  http.expectOne('/api/v1/bandeja').flush([]);
  http.expectOne('/api/v1/poas').flush(planes);
  f.detectChanges();
  expect(avisos()).toBe('0');
  http.verify();
});
