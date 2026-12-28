import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { Session } from '../auth/session';
import { Pei } from '../pei/pei-api';
import { poaStateLabels } from './poa-state';

interface Dependencia {
  id: string;
  nombre: string;
  activa: boolean;
}

interface Poa {
  id: string;
  anio: number;
  estado: string;
  fechaInicio: string;
  fechaFin: string;
  peiId: string | null;
  peiVersionId: string | null;
  alineacionPorRevisar: boolean;
  peiNombre: string | null;
  presupuestoReferencia: string | null;
  dependenciaId: string | null;
}

@Component({
  imports: [FormsModule, RouterLink, DatePipe],
  templateUrl: './poa-list.html',
  styleUrl: './poa-list.css',
})
export class PoaList {
  readonly stateLabels = poaStateLabels;
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);
  readonly plans = signal<Poa[]>([]);
  readonly strategic = signal<Pei[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly peiLoadError = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly createdPoaId = signal<string | null>(null);
  readonly showForm = signal(false);
  readonly year = signal<number | null>(new Date().getFullYear());
  readonly yearError = computed(() => {
    const year = this.year();
    if (year === null) return 'Introduce el año del POA.';
    if (!Number.isInteger(year) || year < 1 || year > 9999)
      return 'Introduce un año entero entre 1 y 9999.';
    return '';
  });
  readonly peiId = signal('');
  readonly dependenciaElegida = signal('');
  readonly dependencias = signal<Dependencia[]>([]);
  readonly dependenciasActivas = computed(() => this.dependencias().filter((area) => area.activa));
  readonly nombresDependencias = computed(
    () => new Map(this.dependencias().map((area) => [area.id, area.nombre])),
  );
  readonly dependenciaAsignada = computed(() => this.session.active()?.dependenciaId ?? null);
  readonly cargandoDependencias = signal(false);
  readonly errorDependencias = signal(false);
  readonly candidates = computed(() => {
    const year = this.year();
    if (this.yearError()) return this.strategic().filter((plan) => plan.id === this.peiId());
    return this.strategic().filter(
      (plan) =>
        year !== null &&
        Number(plan.fechaInicio.slice(0, 4)) <= year &&
        year <= Number(plan.fechaFin.slice(0, 4)),
    );
  });

  readonly estadoLocal = signal('');
  private clave() {
    const scope = this.session.draftScope();
    return scope && this.session.canFormulatePoa()
      ? JSON.stringify(['sisplan.poa.nuevo', ...scope, this.session.active()?.rol, this.dependenciaAsignada()]) : null;
  }
  private readonly claveInicial = this.clave();

  private sinConfirmar = false;
  recordar(incierto = false) {
    this.sinConfirmar = incierto;
    if (!this.claveInicial || this.claveInicial !== this.clave()) return false;
    try {
      sessionStorage.setItem(this.claveInicial, JSON.stringify({anio:this.year(), area:this.dependenciaElegida(), pei:this.peiId(), incierto}));
      this.estadoLocal.set(incierto ? 'Sin confirmación del servidor. Comprueba el listado antes de reintentar.' : 'Borrador local en esta pestaña. Aún no se ha enviado.');
      return true;
    } catch { this.estadoLocal.set('No se pudo conservar el borrador en esta pestaña.'); return false; }
  }

  constructor() {
    if (this.claveInicial) {
      try {
        const d = JSON.parse(sessionStorage.getItem(this.claveInicial) ?? 'null');
        if (d && (d.anio === null || typeof d.anio === 'number') && typeof d.area === 'string' && typeof d.pei === 'string') {
          this.year.set(d.anio); this.dependenciaElegida.set(d.area); this.peiId.set(d.pei);
          this.showForm.set(true); this.recordar(d.incierto === true);
        }
      } catch { this.error.set('No se pudo recuperar el borrador.'); }
    }
    this.load();
    this.cargarDependencias();
  }

  cargarDependencias() {
    this.cargandoDependencias.set(true);
    this.errorDependencias.set(false);
    this.http
      .get<{ dependencias: Dependencia[] }>('/api/v1/organizacion')
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.cargandoDependencias.set(false)),
      )
      .subscribe({
        next: ({ dependencias }) => this.dependencias.set(dependencias),
        error: () => this.errorDependencias.set(true),
      });
  }

  private readonly injector = inject(Injector);
  private readonly createPoa = viewChild<ElementRef<HTMLButtonElement>>('createPoa');
  private readonly yearInput = viewChild<ElementRef<HTMLInputElement>>('yearInput');
  private readonly programPoa = viewChild<ElementRef<HTMLAnchorElement>>('programPoa');

  abrirFormulario() {
    this.showForm.set(true);
    this.notice.set('');
    this.createdPoaId.set(null);
    afterNextRender(() => this.yearInput()?.nativeElement.focus(), { injector: this.injector });
  }

  cancelarFormulario() {
    this.cerrarFormulario();
    afterNextRender(() => this.createPoa()?.nativeElement.focus(), { injector: this.injector });
  }

  cerrarFormulario() {
    this.estadoLocal.set('');
    try { if (this.claveInicial) sessionStorage.removeItem(this.claveInicial); }
    catch { this.error.set('No se pudo quitar la copia local.'); }
    this.showForm.set(false);
    this.error.set('');
    this.dependenciaElegida.set('');
    this.peiId.set('');
  }

  load() {
    this.loading.set(true);
    this.loadError.set(false);
    this.http
      .get<Poa[]>('/api/v1/poas')
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (plans) => this.plans.set(plans),
        error: () => this.loadError.set(true),
      });

    if (!this.session.pei()) return;
    this.peiLoadError.set(false);
    this.http
      .get<Pei[]>('/api/v1/peis', { params: { oficiales: true } })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (peis) => this.strategic.set(peis.filter((plan) => plan.estado === 'publicado')),
        error: () => this.peiLoadError.set(true),
      });
  }

  readonly vinculo = signal<{id:string; etag:string} | null>(null);
  readonly errorVinculo = signal('');

  compatibles(poa: Poa) {
    return this.strategic().filter(p => p.fechaInicio <= poa.fechaInicio && p.fechaFin >= poa.fechaFin);
  }

  abrirVinculo(poa: Poa) {
    if (this.saving()) return;
    this.vinculo.set(null); this.errorVinculo.set(''); this.saving.set(true);
    this.http.get(`/api/v1/poas/${poa.id}/programacion`, { observe:'response' })
      .pipe(takeUntilDestroyed(this.destroy), finalize(() => this.saving.set(false)))
      .subscribe({ next: r => {
        const etag = r.headers.get('ETag');
        if (etag) this.vinculo.set({id:poa.id, etag});
        else this.errorVinculo.set('No se pudo verificar la revisión del POA.');
      }, error: () => this.errorVinculo.set('No se pudo consultar el POA.') });
  }

  confirmarVinculo(poa: Poa, peiVersionId: string) {
    const v = this.vinculo();
    if (this.saving() || v?.id !== poa.id || !this.compatibles(poa).some(p => p.versionId === peiVersionId)) return;
    this.saving.set(true); this.errorVinculo.set('');
    this.http.put(`/api/v1/poas/${poa.id}/pei`, {peiVersionId}, {headers:{'If-Match':v.etag}})
      .pipe(takeUntilDestroyed(this.destroy), finalize(() => this.saving.set(false)))
      .subscribe({ next: () => { this.vinculo.set(null); this.notice.set(`POA ${poa.anio} vinculado.`); this.createdPoaId.set(null); this.load(); },
        error: (e: HttpErrorResponse) => { this.vinculo.set(null); this.errorVinculo.set(e.error?.title ?? 'No se pudo vincular el PEI. Consulta la revisión e inténtalo de nuevo.'); } });
  }

  comprobarVigenciaPei() {
    const id = this.peiId();
    if (id && !this.yearError() && !this.candidates().some((plan) => plan.id === id)) {
      this.peiId.set('');
    }
  }

  canLeave() {
    if (this.saving()) return false;
    if (!this.showForm()) return true;
    return window.confirm(this.recordar(this.sinConfirmar)
      ? 'El formulario se conserva en esta pestaña mientras sigas en la misma sesión e institución. ¿Salir?'
      : 'No se pudo conservar el formulario del POA. ¿Salir y descartar los cambios?');
  }

  save() {
    const anio = this.year();
    if (
      !this.session.canFormulatePoa() ||
      this.saving() ||
      this.cargandoDependencias() ||
      this.yearError()
    )
      return;
    this.error.set('');
    this.notice.set('');
    this.createdPoaId.set(null);
    if (this.claveInicial !== this.clave()) return;
    if (this.dependenciaElegida() && !this.dependenciasActivas().some(a => a.id === this.dependenciaElegida())) {
      this.error.set('Selecciona una dependencia vigente antes de guardar.'); return;
    }
    if (this.peiId() && (!this.session.pei() || !this.candidates().some(p => p.id === this.peiId()))) {
      this.error.set('El PEI elegido no está disponible. Revisa el vínculo antes de guardar.'); return;
    }
    this.recordar(true);
    this.saving.set(true);
    this.http
      .post<Poa>('/api/v1/poas', {
        anio,
        peiId: (this.session.pei() && this.peiId()) || null,
        dependenciaId: this.dependenciaAsignada() ?? (this.dependenciaElegida() || null),
      })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (poa) => {
          this.plans.update((plans) => [...plans, poa].sort((a, b) => b.anio - a.anio));
          this.notice.set(`POA ${poa.anio} creado.`);
          this.createdPoaId.set(poa.id);
          this.cerrarFormulario();
          afterNextRender(() => this.programPoa()?.nativeElement.focus(), { injector: this.injector });
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(
            error.error?.errors?.presupuestoReferencia?.[0] ??
              error.error?.title ??
              'No pudimos guardar el POA.',
          ),
      });
  }
}
