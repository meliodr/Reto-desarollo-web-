import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import {
  Pei,
  PeiApi,
  PeiField,
  PeiWrite,
  VersionedPei,
  fieldLabels,
  fieldOrder,
  peiStateLabels,
} from './pei-api';
import { peiPeriodValidator, trimmedMinLength, trimmedRequired } from './pei-validation';
import { Feedback } from './feedback';
import { PeiEjes } from './pei-ejes';
import { Session } from '../auth/session';
import { PeiWorkflow, needsReason } from './pei-workflow';
import { PeiPoas } from './pei-poas';
import { PeiMapa } from './pei-mapa';
import { PeiEstructura } from './pei-estructura';
import { PeiVersiones } from './pei-versiones';
import { PeiExcel } from './pei-excel';
import { PeiSucesion } from './pei-sucesion';

@Component({
  imports: [
    RouterLink,
    ReactiveFormsModule,
    PeiEjes,
    PeiWorkflow,
    PeiPoas,
    PeiMapa,
    PeiVersiones,
    PeiExcel,
    PeiSucesion,
    PeiEstructura,
  ],
  templateUrl: './pei-form.html',
  styleUrl: './pei-form.css',
})
export class PeiForm implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(PeiApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly feedback = inject(Feedback);
  private readonly destroy = inject(DestroyRef);
  private readonly cancelReads = new Subject<void>();
  @ViewChild('errorSummary') errorSummary?: ElementRef<HTMLElement>;
  @ViewChild(PeiEjes) private ejes?: PeiEjes;
  @ViewChild(PeiMapa) private mapa?: PeiMapa;
  @ViewChild(PeiWorkflow) private workflow?: PeiWorkflow;
  @ViewChild(PeiVersiones) private versions?: PeiVersiones;
  readonly form = this.fb.group(
    {
      nombre: ['', [trimmedRequired, trimmedMinLength(3), Validators.maxLength(200)]],
      tipo: this.fb.control<PeiWrite['tipo']>('ordinario'),
      fechaInicio: ['', Validators.required],
      fechaFin: ['', Validators.required],
      mision: ['', Validators.maxLength(4000)],
      vision: ['', Validators.maxLength(4000)],
      valores: ['', Validators.maxLength(4000)],
    },
    { validators: peiPeriodValidator },
  );
  readonly session = inject(Session);
  readonly current = signal<Pei | null>(null);
  readonly workflowPending = signal(false);
  readonly structureRevision = signal(0);
  readonly objectiveRevision = signal(0);
  readonly stateLabels = peiStateLabels;
  readonly etag = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly saveError = signal('');
  readonly serverErrors = signal<Record<string, string[]>>({});
  readonly conflict = signal(false);
  readonly latest = signal<VersionedPei | null>(null);
  readonly checkingLatest = signal(false);
  readonly requestUncertain = signal(false);
  readonly saved = signal(false);
  readonly labels = fieldLabels;
  readonly narrativeFields: PeiField[] = ['mision', 'vision', 'valores'];
  private id: string | null = null;
  private localKey: string | null = null;
  readonly recoveryNotice = signal('');
  private draftKey() {
    const scope = this.session.draftScope();
    return scope && this.session.canPlan()
      ? 'sisplan.borrador.pei.' + JSON.stringify([...scope, this.session.active()?.rol, this.session.active()?.dependenciaId, this.id])
      : null;
  }
  private remember(uncertain = this.requestUncertain()) {
    if (!this.localKey || this.localKey !== this.draftKey() || this.isReadOnly()) return false;
    try {
      sessionStorage.setItem(
        this.localKey,
        JSON.stringify({ fields: this.form.getRawValue(), etag: this.etag(), uncertain }),
      );
      return true;
    } catch {
      this.recoveryNotice.set(
        'No hay almacenamiento disponible en esta pestaña. No la cierres sin guardar.',
      );
      return false;
    }
  }
  private forget() {
    if (this.localKey)
      try {
        sessionStorage.removeItem(this.localKey);
      } catch {
        /* Almacenamiento no disponible. */
      }
  }
  private recover() {
    if (!this.localKey || this.localKey !== this.draftKey() || this.isReadOnly()) return;
    try {
      const raw = sessionStorage.getItem(this.localKey);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (
        !fieldOrder.every((f) => typeof draft?.fields?.[f] === 'string') ||
        !['ordinario', 'extraordinario'].includes(draft.fields.tipo)
      )
        return;
      if (this.id && typeof draft.etag !== 'string') return;
      if (this.id && this.etag() !== draft.etag) {
        this.latest.set({ data: this.current()!, etag: this.etag() });
        this.conflict.set(true);
        this.saveError.set('La versión guardada cambió. Compara tu propuesta con la del servidor.');
        this.etag.set(draft.etag);
      }
      this.form.patchValue(draft.fields, { emitEvent: false });
      this.form.markAsDirty();
      this.requestUncertain.set(draft.uncertain === true);
      if (this.requestUncertain())
        this.saveError.set(
          'El último envío no está confirmado. Comprueba el registro antes de reintentar.',
        );
      this.recoveryNotice.set('Propuesta recuperada de esta pestaña. No se ha vuelto a enviar.');
    } catch {
      this.recoveryNotice.set('No se pudo recuperar la propuesta de esta pestaña.');
    }
  }
  ngOnInit() {
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      if (this.form.dirty) this.remember();
    });
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.id = params.get('id');
      this.current.set(null);
      this.etag.set(null);
      this.saved.set(false);
      this.load();
    });
  }
  load() {
    this.cancelReads.next();
    this.checkingLatest.set(false);
    this.localKey = this.draftKey();
    this.recoveryNotice.set('');
    if (!this.id) {
      this.form.reset(undefined, { emitEvent: false });
      this.conflict.set(false);
      this.latest.set(null);
      this.requestUncertain.set(false);
      this.saveError.set('');
      this.loadError.set('');
      this.loading.set(false);
      this.recover();
      return;
    }
    this.loading.set(true);
    this.loadError.set('');
    this.api
      .get(this.id)
      .pipe(takeUntil(this.cancelReads), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (value) => {
          this.apply(value);
          this.recover();
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loadError.set(
            error.status === 404
              ? 'Este PEI no existe o ya no está disponible.'
              : 'No pudimos abrir el PEI. Comprueba la API local y vuelve a intentarlo.',
          );
          this.loading.set(false);
        },
      });
  }
  private apply(value: VersionedPei) {
    this.current.set(value.data);
    this.etag.set(value.etag);
    const p = value.data;
    this.form.reset(
      {
        nombre: p.nombre,
        tipo: p.tipo,
        fechaInicio: p.fechaInicio,
        fechaFin: p.fechaFin,
        mision: p.mision,
        vision: p.vision,
        valores: p.valores,
      },
      { emitEvent: false },
    );
    this.syncFormDisabled();
    this.submitted.set(false);
    this.serverErrors.set({});
    this.saveError.set('');
    this.conflict.set(false);
    this.latest.set(null);
    this.requestUncertain.set(false);
    if (!value.etag)
      this.saveError.set(
        'La API no devolvió la versión del registro (ETag). Vuelve a consultar el PEI antes de editarlo.',
      );
  }
  isReadOnly() {
    const current = this.current();
    return (
      (current !== null && !['borrador', 'observado'].includes(current.estado)) ||
      !this.session.canPlan()
    );
  }
  workflowBlocked() {
    return (
      this.form.dirty ||
      this.saving() ||
      this.conflict() ||
      this.requestUncertain() ||
      !!this.ejes?.hasPendingChanges() ||
      !!this.mapa?.hasPendingChanges()
    );
  }
  applyTransition(value: VersionedPei) {
    this.apply(value);
    this.saved.set(false);
  }
  setWorkflowPending(pending: boolean) {
    this.workflowPending.set(pending);
    this.syncFormDisabled();
  }
  refreshWorkflow() {
    if (
      !this.navigationBlocked() ||
      window.confirm('Actualiza el estado del PEI y descarta los cambios sin guardar. ¿Continuar?')
    ) {
      this.forget();
      this.load();
    }
  }
  private syncFormDisabled() {
    if (this.isReadOnly() || this.workflowPending() || this.saving()) {
      this.form.disable({ emitEvent: false });
    } else {
      this.form.enable({ emitEvent: false });
      if (this.current()?.versionOrigenId) {
        this.form.controls.tipo.disable({ emitEvent: false });
        this.form.controls.fechaInicio.disable({ emitEvent: false });
        this.form.controls.fechaFin.disable({ emitEvent: false });
      }
    }
  }
  isNew() {
    return !this.id;
  }
  years() {
    return this.form.controls.tipo.value === 'ordinario' ? 4 : 5;
  }

  completePeriod() {
    const { fechaInicio } = this.form.getRawValue();
    const firstYear = Number(fechaInicio.slice(0, 4));
    const lastYear = firstYear + this.years() - 1;
    if (this.form.controls.fechaFin.disabled || !fechaInicio || firstYear < 1 || lastYear > 9999)
      return;
    const end = this.form.controls.fechaFin;
    end.setValue(`${String(lastYear).padStart(4, '0')}-12-31`);
    end.markAsDirty();
    this.clearFieldError('fechaFin');
  }

  /** Lleva al lector a una sección del plan sin cambiar la ruta. */
  irA(event: Event, id: string) {
    event.preventDefault();
    const destino = document.getElementById(id);
    destino?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    destino?.setAttribute('tabindex', '-1');
    destino?.focus({ preventScroll: true });
  }

  refreshStructure() {
    this.structureRevision.update((value) => value + 1);
  }

  refreshObjectives() {
    this.objectiveRevision.update((value) => value + 1);
  }
  periodLabel() {
    const { fechaInicio, fechaFin } = this.form.getRawValue();
    return fechaInicio && fechaFin
      ? `${fechaInicio.slice(0, 4)} — ${fechaFin.slice(0, 4)}`
      : 'Período por definir';
  }
  fieldError(field: PeiField): string {
    const remote = this.serverErrors()[field];
    if (remote?.length) return remote.join(' ');
    const control = this.form.controls[field];
    if (!this.submitted() && !control.touched) return '';
    if (control.hasError('required'))
      return `Completa ${field === 'nombre' ? 'el nombre del plan' : field === 'mision' ? 'la misión' : field === 'vision' ? 'la visión' : field === 'valores' ? 'los valores' : field === 'fechaInicio' ? 'la fecha de inicio' : 'la fecha de fin'}.`;
    if (control.hasError('minlength'))
      return 'Escribe al menos 3 caracteres para el nombre del plan.';
    if (control.hasError('maxlength'))
      return `Usa un máximo de ${field === 'nombre' ? 200 : 4000} caracteres.`;
    if (field === 'fechaFin') {
      if (this.form.hasError('invalidDates')) return 'Introduce fechas de calendario válidas.';
      if (this.form.hasError('reversedDates'))
        return 'La fecha de fin debe ser igual o posterior a la de inicio.';
      if (this.form.hasError('periodYears'))
        return `El período debe abarcar ${this.years()} años calendario, contando el año inicial y el final.`;
    }
    return '';
  }
  errors() {
    return fieldOrder
      .map((field) => ({ field, message: this.fieldError(field) }))
      .filter((error) => error.message);
  }
  clearFieldError(field: PeiField) {
    const errors = { ...this.serverErrors() };
    delete errors[field];
    this.serverErrors.set(errors);
    this.saved.set(false);
  }
  focusField(event: Event, field: PeiField) {
    event.preventDefault();
    document.getElementById(field)?.focus();
  }
  private focusErrors() {
    setTimeout(() => this.errorSummary?.nativeElement.focus());
  }
  submit() {
    if (
      this.isReadOnly() ||
      this.workflowPending() ||
      this.saving() ||
      this.requestUncertain() ||
      this.conflict()
    )
      return;
    this.submitted.set(true);
    this.saveError.set('');
    this.serverErrors.set({});
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.focusErrors();
      return;
    }
    const existing = this.current(),
      etag = this.etag();
    if (existing && !etag) {
      this.saveError.set(
        'Falta la versión del registro. Vuelve a abrir este PEI antes de guardar.',
      );
      this.focusErrors();
      return;
    }
    this.saving.set(true);
    this.remember(true);
    this.syncFormDisabled();
    this.saved.set(false);
    const request = existing
      ? this.api.update(existing.versionId, this.form.getRawValue(), etag!)
      : this.api.create(this.form.getRawValue());
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (value) => {
        this.saving.set(false);
        this.forget();
        this.recoveryNotice.set('');
        this.syncFormDisabled();
        this.form.markAsPristine();
        this.feedback.message.set(
          `El borrador «${value.data.nombre}» está disponible en el listado.`,
        );
        if (!existing) {
          this.router.navigate(['/peis', value.data.id]);
        } else {
          this.apply(value);
          this.saved.set(true);
        }
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.syncFormDisabled();
        if (error.status === 422) {
          const errors = error.error?.errors;
          if (errors && typeof errors === 'object') {
            const mapped: Record<string, string[]> = {};
            for (const [key, value] of Object.entries(errors)) {
              const normalized = key.replace(/^\$\./, '').replace(/^./, (c) => c.toLowerCase());
              mapped[normalized] = Array.isArray(value) ? value.map(String) : [String(value)];
            }
            this.serverErrors.set(mapped);
          }
          this.saveError.set('Revisa los datos señalados. La API no ha guardado estos cambios.');
        } else if (error.status === 412) {
          this.conflict.set(true);
          this.saveError.set(
            'Otra sesión cambió este PEI. Tus cambios siguen aquí: consulta la versión actual antes de continuar.',
          );
        } else if (error.status === 428) {
          this.saveError.set(
            'La API necesita una versión válida para guardar. Vuelve a consultar este PEI.',
          );
        } else if (error.status === 0 || error.status >= 500) {
          this.requestUncertain.set(true);
          this.saveError.set(
            'No pudimos confirmar el resultado del guardado. Antes de volver a enviar, consulta el listado o la versión actual para comprobar si se guardó. Tus datos siguen en este formulario.',
          );
        } else {
          this.saveError.set(
            error.status === 403
              ? 'No tienes permiso para guardar este registro.'
              : error.status === 409
                ? (error.error?.detail ??
                  'El PEI cambió. Consulta el estado y el período del plan.')
                : 'No fue posible guardar el borrador. Tus datos permanecen en el formulario.',
          );
        }
        this.focusErrors();
        this.remember();
      },
    });
  }
  fetchLatest() {
    if (!this.id) return;
    this.checkingLatest.set(true);
    this.api
      .get(this.id)
      .pipe(takeUntil(this.cancelReads), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (value) => {
          this.latest.set(value);
          this.checkingLatest.set(false);
        },
        error: () => {
          this.saveError.set(
            'No pudimos consultar la versión actual. Tus cambios se conservan; inténtalo de nuevo.',
          );
          this.checkingLatest.set(false);
        },
      });
  }
  replaceWithLatest() {
    const latest = this.latest();
    if (
      latest &&
      !this.saving() &&
      !this.workflowPending() &&
      window.confirm(
        'Se reemplazarán los campos de este formulario por la versión guardada en el servidor. Tus cambios sin guardar se descartarán. ¿Continuar?',
      )
    ) {
      this.forget();
      this.recoveryNotice.set('');
      this.apply(latest);
    }
  }
  differences() {
    const latest = this.latest();
    if (!latest) return [];
    const local = this.form.getRawValue();
    return fieldOrder
      .filter((field) => local[field] !== latest.data[field])
      .map((field) => ({
        field,
        label: fieldLabels[field],
        local: local[field],
        server: latest.data[field],
      }));
  }
  acknowledgeUncertain() {
    if (
      window.confirm(
        'Confirma que ya revisaste el listado o el registro y que estos cambios no se guardaron. Volver a enviar podría crear un duplicado si la primera solicitud sí terminó.',
      )
    ) {
      this.requestUncertain.set(false);
      this.remember(false);
      this.saveError.set('');
    }
  }
  private navigationBlocked() {
    return (
      this.workflowPending() ||
      this.workflowBlocked() ||
      (needsReason(this.workflow?.confirmAction() ?? null) && !!this.workflow?.reason().trim()) ||
      (!!this.versions?.editRevision() && !!this.versions.reason().trim())
    );
  }
  canLeave() {
    if (!this.navigationBlocked()) return true;
    if (this.saving()) return false;
    const conservado = this.form.dirty && this.remember();
    return window.confirm(conservado
      ? 'La ficha se conserva en esta pestaña mientras sigas en la misma sesión e institución. Se perderán otros cambios sin guardar. ¿Salir?'
      : 'Hay cambios sin guardar que se pueden perder al salir. ¿Continuar?');
  }
  @HostListener('window:beforeunload', ['$event']) beforeUnload(event: BeforeUnloadEvent) {
    if (this.navigationBlocked()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
}
