import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { Session } from '../auth/session';
import { PoaContinuidad } from './poa-continuidad';

const url = '/api/v1/poas/plan';
const propuesta = {
  productoId: 'p',
  periodo: '2026-10-01',
  ejecucion: 'Trabajo parcial',
  completadas: 'Dos entregas',
  pendientes: 'Una entrega',
  metas: 'Una unidad',
  evidencias: 'Acta 10',
  motivo: 'Completar el año siguiente',
  respaldo: 'Decisión institucional',
};
function abrir(version = 'v1', sujeto = 'ana', publicado = true) {
  TestBed.configureTestingModule({
    imports: [PoaContinuidad],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ id: 'plan' }) } },
      },
    ],
  });
  const sesion = TestBed.inject(Session),
    cambios = new Subject<void>();
  sesion.active.set({
    id: 'institucion',
    nombre: 'Institución',
    rol: 'ResponsableArea',
    dependenciaId: 'area',
    modulos: { pei: false, poa: true },
  });
  vi.spyOn(sesion, 'draftScope').mockReturnValue(['kc', sujeto, 'institucion']);
  Object.defineProperty(sesion, 'contextChanged', { value: cambios.asObservable() });
  const f = TestBed.createComponent(PoaContinuidad),
    http = TestBed.inject(HttpTestingController);
  const cargar = () => {
    http.expectOne(url + '/programacion').flush({
      plan: { anio: 2026, estado: 'publicado' },
      productos: [{ id: 'p', nombre: 'Producto', estado: 'aprobado_tecnico', versionId: version }],
      composiciones: publicado ? [{ versionId: version, estado: 'publicada' }] : [],
    });
    http.expectOne(url + '/continuidades').flush([]);
    f.detectChanges();
  };
  cargar();
  return { f, c: f.componentInstance, http, cargar, cambios };
}
afterEach(() => sessionStorage.clear());

it('conserva las ediciones reales de los controles sin presentar la solicitud', async () => {
  const inicial = abrir();
  await inicial.f.whenStable();
  const form: HTMLFormElement = inicial.f.nativeElement.querySelector('form');
  const producto = form.querySelector<HTMLSelectElement>('[name="productoId"]')!;
  producto.value = 'p';
  producto.dispatchEvent(new Event('change'));
  const motivo = form.querySelector<HTMLTextAreaElement>('[name="motivo"]')!;
  motivo.value = 'Continuidad pendiente de revisión';
  motivo.dispatchEvent(new Event('input'));
  inicial.f.detectChanges();
  inicial.http.expectNone((r) => r.method === 'POST');
  inicial.f.destroy();
  TestBed.resetTestingModule();
  const recuperada = abrir();
  expect(recuperada.c.propuesta.productoId).toBe('p');
  expect(recuperada.c.propuesta['motivo']).toBe('Continuidad pendiente de revisión');
  recuperada.http.expectNone((r) => r.method === 'POST');
  recuperada.http.verify();
});

it('recupera la solicitud tras un envío incierto y conserva texto ante ventana cerrada, sin enviar automáticamente', async () => {
  const inicial = abrir();
  inicial.c.propuesta = { ...propuesta };
  inicial.c.conservar();
  inicial.f.detectChanges();
  await inicial.f.whenStable();
  const form = () => inicial.f.nativeElement.querySelector('form') as HTMLFormElement;
  form().dispatchEvent(new Event('submit', { cancelable: true }));
  const envio = inicial.http.expectOne(url + '/continuidades');
  expect(envio.request.body.motivo).toBe(propuesta.motivo);
  envio.error(new ProgressEvent('error'));
  inicial.f.destroy();
  TestBed.resetTestingModule();
  const { f, c, http, cargar } = abrir();
  await f.whenStable();
  expect(c.propuesta).toEqual(propuesta);
  expect(c.local?.mensaje()).toContain('sin confirmación');
  http.expectNone((r) => r.method === 'POST');
  const enviar = () =>
    f.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
  enviar();
  http.expectOne(url + '/continuidades').flush({}, { status: 409, statusText: 'Conflict' });
  expect(c.propuesta).toEqual(propuesta);
  expect(sessionStorage.length).toBe(1);
  enviar();
  http.expectOne(url + '/continuidades').flush({ id: 'solicitud' });
  cargar();
  expect(sessionStorage.length).toBe(0);
  expect(c.propuesta.productoId).toBe('');
  http.verify();
});

it('separa cuentas y bloquea la propuesta recuperada si cambia la versión publicada', () => {
  const inicial = abrir();
  inicial.c.propuesta = { ...propuesta };
  inicial.c.conservar();
  inicial.f.destroy();
  TestBed.resetTestingModule();
  const ajena = abrir('v1', 'bea');
  expect(ajena.c.propuesta.productoId).toBe('');
  ajena.http.verify();
  ajena.f.destroy();
  TestBed.resetTestingModule();
  const { f, c, http } = abrir('v2');
  expect(c.propuesta).toEqual(propuesta);
  expect(c.conflicto()).toContain('cambió de versión');
  f.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
  http.expectNone((r) => r.method === 'POST');
  c.descartar();
  expect(sessionStorage.length).toBe(0);
  http.verify();
});

it('cancela las consultas al cambiar de ámbito y retira los datos de la vista', () => {
  const { c, f, http, cambios } = abrir();
  c.cargar();
  const plan = http.expectOne(url + '/programacion'),
    lista = http.expectOne(url + '/continuidades');
  cambios.next();
  expect(plan.cancelled).toBe(true);
  expect(lista.cancelled).toBe(true);
  expect(c.datos()).toBeNull();
  expect(c.registros()).toEqual([]);
  expect(c.local).toBeNull();
  c.cargar();
  http.expectNone(url + '/programacion');
  f.detectChanges();
  expect(f.nativeElement.querySelector('form')).toBeNull();
  http.verify();
});

it('mantiene visible una propuesta incompleta aunque no haya productos publicados', async () => {
  const inicial = abrir();
  inicial.c.propuesta = { ...propuesta, productoId: '' };
  inicial.c.conservar();
  inicial.f.destroy();
  TestBed.resetTestingModule();
  const { f, c, http } = abrir('v1', 'ana', false);
  await f.whenStable();
  expect(c.propuesta['motivo']).toBe(propuesta.motivo);
  expect(f.nativeElement.querySelector('form')).not.toBeNull();
  expect(f.nativeElement.querySelector('[name="motivo"]').value).toBe(propuesta.motivo);
  http.expectNone((r) => r.method === 'POST');
  http.verify();
});
