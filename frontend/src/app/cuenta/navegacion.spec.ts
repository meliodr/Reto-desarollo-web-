import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Session } from '../auth/session';
import { App } from '../app';
import { Avisos } from './avisos';
import { PreferenciasService } from './preferencias';

function activar(rol: string, pei = true, poa = true) {
  TestBed.inject(Session).active.set({
    id: '00000000-0000-0000-0000-000000000001',
    nombre: 'Institución A',
    rol,
    dependenciaId: null,
    modulos: { pei, poa },
  });
}

function enlaces(rol: string, pei = true, poa = true): string[] {
  TestBed.configureTestingModule({
    imports: [App],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  activar(rol, pei, poa);
  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  const nav: HTMLElement = fixture.nativeElement.querySelector(
    'nav[aria-label="Navegación principal"]',
  );
  return [...nav.querySelectorAll('a')].map((a) => a.childNodes[1]?.textContent?.trim() ?? '');
}

describe('barra lateral por rol', () => {
  it('el analista ve planificación, seguimiento, informes y su cuenta, sin auditoría', () => {
    expect(enlaces('AnalistaPlanificacion')).toEqual([
      'Tablero',
      'Avisos',
      'Planes estratégicos',
      'Planes operativos',
      'Seguimiento',
      'Informes',
      'Ventanas de formulación',
      'Calendario',
      'Mi perfil',
      'Configuración',
    ]);
  });

  it('el auditor consulta además el historial de auditoría', () => {
    expect(enlaces('Auditor')).toContain('Auditoría');
  });

  it('el administrador institucional no ve expedientes PEI ni POA', () => {
    const lista = enlaces('AdministradorInstitucional');
    expect(lista).toContain('Auditoría');
    expect(lista).not.toContain('Planes estratégicos');
    expect(lista).not.toContain('Planes operativos');
    expect(lista).not.toContain('Seguimiento');
    expect(lista).not.toContain('Informes');
  });

  it('sin módulo POA se ocultan los planes operativos y los informes', () => {
    const lista = enlaces('AnalistaPlanificacion', true, false);
    expect(lista).toContain('Planes estratégicos');
    expect(lista).not.toContain('Planes operativos');
    expect(lista).not.toContain('Informes');
  });

  it('el involucrado solo ve el tablero y su cuenta', () => {
    expect(enlaces('Involucrado')).toEqual(['Tablero', 'Mi perfil', 'Configuración']);
  });
});

describe('avisos', () => {
  it('separa las tareas pendientes de las informativas y filtra por texto', () => {
    TestBed.configureTestingModule({
      imports: [Avisos],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    activar('AnalistaPlanificacion');
    const fixture = TestBed.createComponent(Avisos);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/bandeja')
      .flush([
        {
          id: '1',
          accion: 'Remitir solicitud',
          detalle: '2026 · Reprogramar',
          fecha: '2026-12-16',
          ruta: '/poas/1/ejecucion',
        },
        {
          id: '2',
          accion: 'Consultar rechazo',
          detalle: '2026 · Licencias',
          fecha: '2026-11-02',
          ruta: '/poas/1/ejecucion',
        },
      ]);
    fixture.detectChanges();
    const grupos = fixture.nativeElement.querySelectorAll('.grupos section');
    expect(grupos[0].textContent).toContain('Remitir solicitud');
    expect(grupos[1].textContent).toContain('Consultar rechazo');
    fixture.componentInstance.texto.set('licencias');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('1 de 2 avisos');
    expect(grupos[0].textContent).not.toContain('Remitir solicitud');
  });
});

describe('preferencias de lectura', () => {
  it('aplica el tamaño de letra y el contraste al documento y los conserva', () => {
    const prefs = TestBed.inject(PreferenciasService);
    prefs.cambiar({ letra: 'grande', contraste: true });
    TestBed.tick();
    expect(document.documentElement.dataset['letra']).toBe('grande');
    expect(document.documentElement.classList.contains('alto-contraste')).toBe(true);
    expect(JSON.parse(localStorage.getItem('sisplan.preferencias')!).letra).toBe('grande');
    prefs.restablecer();
    TestBed.tick();
    expect(document.documentElement.classList.contains('alto-contraste')).toBe(false);
  });
});
