import { activateAnalyst } from '../../testing/membresia';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { PeiForm } from './pei-form';
import { Pei, PeiApi, VersionedPei } from './pei-api';
import { Feedback } from './feedback';

const example: Pei = {
  id: 'pei-1',
  versionId: 'version-1',
  nombre: 'Plan institucional',
  tipo: 'ordinario',
  fechaInicio: '2026-01-01',
  fechaFin: '2029-12-31',
  mision: 'Servir a la comunidad.',
  vision: 'Una institución accesible.',
  valores: 'Transparencia y responsabilidad.',
  estado: 'borrador',
};
describe('PeiForm save failure recovery', () => {
  let component: PeiForm;
  let routeParams: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  const api = { get: vi.fn(), update: vi.fn(), create: vi.fn() };
  beforeEach(() => {
    api.get.mockReturnValue(of({ data: { ...example }, etag: '"rev-1"' }));
    api.update.mockReset();
    api.create.mockReset();
    routeParams = new BehaviorSubject(convertToParamMap({ id: 'pei-1' }));
    TestBed.configureTestingModule({
      imports: [PeiForm],
      providers: [
        provideRouter([]),
        { provide: PeiApi, useValue: api },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: routeParams },
        },
      ],
    });
    activateAnalyst();
    component = TestBed.createComponent(PeiForm).componentInstance;
    component.ngOnInit();
  });
  it('RF-059: recupera el texto de la pestaña tras recargar sin reenviar ni adoptar una revisión nueva', () => {
    const session = component.session;
    const scope = vi
      .spyOn(session, 'draftScope')
      .mockReturnValue(['realm', 'editora', 'institución']);
    component.load();
    sessionStorage.clear();
    component.form.markAsDirty();
    component.form.controls.vision.setValue('Propuesta pendiente');
    api.get.mockReturnValue(
      of({ data: { ...example, vision: 'Versión aceptada' }, etag: '"rev-2"' }),
    );
    const reopened = TestBed.createComponent(PeiForm).componentInstance;
    reopened.ngOnInit();
    expect(reopened.form.controls.vision.value).toBe('Propuesta pendiente');
    expect(reopened.conflict()).toBe(true);
    expect(reopened.etag()).toBe('"rev-1"');
    expect(api.update).not.toHaveBeenCalled();
    scope.mockReturnValue(['realm', 'otra-editora', 'institución']);
    const other = TestBed.createComponent(PeiForm).componentInstance;
    other.ngOnInit();
    expect(other.form.controls.vision.value).toBe('Versión aceptada');
    sessionStorage.clear();
  });
  it('does not submit an empty PEI ficha', () => {
    component.form.reset({ nombre: '', tipo: 'ordinario', fechaInicio: '', fechaFin: '', mision: '', vision: '', valores: '' });
    component.submit();
    expect(api.create).not.toHaveBeenCalled();
    expect(component.form.invalid).toBe(true);
  });
  it('permite guardar el borrador sin inventar misión, visión ni valores', () => {
    component.form.patchValue({ mision: '', vision: '', valores: '' });
    api.update.mockReturnValue(new Subject<VersionedPei>());
    component.submit();
    expect(api.update).toHaveBeenCalledWith(
      example.versionId,
      expect.objectContaining({ mision: '', vision: '', valores: '' }),
      '"rev-1"',
    );
  });
  it('keeps the local draft and old ETag on 412 without announcing success', () => {
    component.form.controls.mision.setValue('Edición de esta sesión.');
    component.form.markAsDirty();
    api.update.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 412, error: { title: 'Versión obsoleta' } }),
      ),
    );
    component.submit();
    expect(component.form.controls.mision.value).toBe('Edición de esta sesión.');
    expect(component.form.dirty).toBe(true);
    expect(component.etag()).toBe('"rev-1"');
    expect(component.conflict()).toBe(true);
    expect(component.saving()).toBe(false);
    expect(TestBed.inject(Feedback).message()).toBe('');
  });
  it('maps 422 errors to the field and preserves values', () => {
    api.update.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 422,
            error: { errors: { nombre: ['Ese nombre necesita revisión.'] } },
          }),
      ),
    );
    component.submit();
    expect(component.fieldError('nombre')).toBe('Ese nombre necesita revisión.');
    expect(component.form.controls.nombre.value).toBe(example.nombre);
    expect(component.saved()).toBe(false);
  });
  it('locks the fields while the save is pending and unlocks after the response', () => {
    const response = new Subject<VersionedPei>();
    api.update.mockReturnValue(response);
    component.submit();
    expect(component.form.disabled).toBe(true);
    response.next({ data: example, etag: '"rev-2"' });
    response.complete();
    expect(component.form.enabled).toBe(true);
    expect(component.saved()).toBe(true);
  });
  it('fetching a newer version does not silently replace local changes', () => {
    component.form.controls.vision.setValue('Mi visión aún no guardada.');
    api.get.mockReturnValue(
      of({ data: { ...example, vision: 'Cambio de otra sesión.' }, etag: '"rev-2"' }),
    );
    component.fetchLatest();
    expect(component.form.controls.vision.value).toBe('Mi visión aún no guardada.');
    expect(component.etag()).toBe('"rev-1"');
    expect(component.differences().find((d) => d.field === 'vision')?.server).toBe(
      'Cambio de otra sesión.',
    );
  });
  it('propone el último día del cuarto o quinto año según el tipo de PEI', () => {
    component.form.controls.fechaInicio.setValue('2026-06-01');
    component.completePeriod();
    expect(component.form.controls.fechaFin.value).toBe('2029-12-31');
    component.form.controls.tipo.setValue('extraordinario');
    component.completePeriod();
    expect(component.form.controls.fechaFin.value).toBe('2030-12-31');
    expect(component.form.dirty).toBe(true);
  });
  it('descarta las respuestas del plan anterior cuando cambia la ruta', () => {
    const pending = new Subject<VersionedPei>();
    api.get.mockReturnValueOnce(pending);
    component.fetchLatest();
    expect(component.checkingLatest()).toBe(true);

    const anotherPlan = { ...example, id: 'pei-2', versionId: 'version-2' };
    api.get.mockReturnValueOnce(of({ data: anotherPlan, etag: '"rev-other"' }));
    routeParams.next(convertToParamMap({ id: anotherPlan.id }));
    pending.next({ data: example, etag: '"rev-old"' });

    expect(api.get).toHaveBeenLastCalledWith(anotherPlan.id);
    expect(component.current()).toBe(anotherPlan);
    expect(component.etag()).toBe('"rev-other"');
    expect(component.latest()).toBeNull();
    expect(component.checkingLatest()).toBe(false);
  });
});
