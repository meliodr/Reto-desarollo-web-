import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, Observable } from 'rxjs';
import { Session } from '../auth/session';
import { PeiMapaApi } from './pei-mapa-api';

interface Medicion {
  id: string;
  indicadorId: string;
  revisionFicha: number | null;
  objetivoCodigo: string;
  objetivo: string;
  eje: string;
  indicador: string;
  inicio: string;
  fin: string;
  valor: string;
  denominador: string | null;
  metodo: 'valor_directo' | 'variacion_absoluta' | 'variacion_porcentual';
  registradaEn: string;
  unidad: string;
  meta: string;
  valorCalculado: string | null;
  cumplimientoPorcentual: string | null;
  cumple: boolean | null;
  motivoCalculo: string | null;
  evidenciaUrl: string;
  estado: 'pendiente' | 'validada' | 'observada';
  motivoRevision: string | null;
}

interface SeguimientoPeriodo {
  actual: Medicion;
  anteriores: Medicion[];
}

@Component({
  imports: [DatePipe, FormsModule, NgTemplateOutlet, RouterLink],
  templateUrl: './pei-seguimiento.html',
  styleUrl: '../plan-detail.css',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class PeiSeguimiento {
  private readonly http = inject(HttpClient);
  private readonly mapa = inject(PeiMapaApi);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  private readonly destroyRef = inject(DestroyRef);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  readonly peiId = computed(() => this.params().get('id')!);
  readonly versionId = computed(() => this.params().get('versionId')!);
  private readonly url = computed(() => `/api/v1/pei-versiones/${encodeURIComponent(this.versionId())}/seguimiento`);
  private readonly refresh = signal(0);
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly canRegister = this.session.canPlan;
  readonly canReview = computed(() => this.session.active()?.rol === 'DirectorPlanificacion');
  readonly measurements = signal<Medicion[]>([]);
  readonly indicators = signal<{ id: string; nombre: string; unidad: string | null; frecuencia: string | null }[]>([]);
  readonly axisFilter = signal('');
  readonly yearFilter = signal('');
  readonly stateFilter = signal<Medicion['estado'] | ''>('');
  readonly axes = computed(() => [...new Set(this.measurements().map((row) => row.eje))].sort());
  readonly years = computed(() => [...new Set(this.measurements().map((row) => row.inicio.slice(0, 4)))].sort().reverse());
  readonly periods = computed(() => {
    const groups = new Map<string, Medicion[]>();
    for (const row of this.measurements()) {
      if ((this.axisFilter() && row.eje !== this.axisFilter()) || !row.inicio.startsWith(this.yearFilter())) continue;
      const key = `${row.indicadorId}:${row.inicio}:${row.fin}`;
      const group = groups.get(key);
      if (group) group.push(row);
      else groups.set(key, [row]);
    }
    const state = this.stateFilter();
    return [...groups.values()].map((group): SeguimientoPeriodo => {
      const actual = group.find((row) => row.estado !== 'observada') ?? group[0];
      return { actual, anteriores: group.filter((row) => row.id !== actual.id) };
    }).filter(({ actual }) => !state || actual.estado === state);
  });
  readonly validated = computed(() => this.periods().filter(({ actual }) => actual.estado === 'validada').length);
  readonly labels = { pendiente: 'Pendiente', validada: 'Validada', observada: 'Observada' };

  form = this.emptyForm();
  reviewReasons: Record<string, string> = {};

  constructor() {
    let previousPage = '';
    effect((cleanup) => {
      const pei = this.peiId();
      const version = this.versionId();
      const url = this.url();
      this.refresh();
      const page = `${pei}:${version}`;
      if (page !== previousPage) {
        previousPage = page;
        this.form = this.emptyForm();
        this.reviewReasons = {};
        this.axisFilter.set('');
        this.yearFilter.set('');
        this.stateFilter.set('');
        this.error.set('');
        this.message.set('');
      }
      this.loading.set(true);
      const request = forkJoin({
        map: this.mapa.consultar(pei, version),
        rows: this.http.get<Medicion[]>(url),
      }).subscribe({
        next: ({ map, rows }) => {
          this.indicators.set(map.ejes.filter((axis) => axis.activo).flatMap((axis) =>
            axis.objetivos.filter((objective) => objective.activo).flatMap((objective) =>
              objective.indicadores.filter((indicator) =>
                indicator.listoParaMedir && ['mensual', 'trimestral', 'semestral', 'anual'].includes(indicator.frecuencia?.trim().toLowerCase() ?? ''),
              ).map((indicator) => ({ ...indicator, nombre: `${objective.codigo} · ${indicator.nombre}` })),
            ),
          ));
          this.measurements.set(rows);
          this.loaded.set(true);
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loaded.set(false);
          this.loading.set(false);
          this.showError(error);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  canLeave() {
    if (this.busy()) return false;
    return !this.hasPendingChanges() || window.confirm('¿Salir y descartar los cambios del seguimiento?');
  }

  beforeUnload(event: BeforeUnloadEvent) {
    if (this.busy() || this.hasPendingChanges()) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  private hasPendingChanges() {
    return Object.values(this.form).some((value) => value !== '') ||
      Object.values(this.reviewReasons).some((value) => value !== '');
  }

  resultUnit(row: Medicion) {
    return row.metodo === 'variacion_porcentual' || row.unidad.trim().toLowerCase() === 'porcentaje'
      ? '%'
      : row.unidad;
  }

  reload() {
    this.error.set('');
    this.refresh.update((counter) => counter + 1);
  }

  chosenIndicator() {
    return this.indicators().find((item) => item.id === this.form.indicadorId);
  }

  register() {
    const indicator = this.chosenIndicator();
    if (!this.canRegister() || !indicator || this.busy()) return;
    this.write(
      this.http.post(`${this.url()}/mediciones`, {
        ...this.form,
        valor: this.form.valor.trim().replace(',', '.'),
        denominador: this.form.denominador.trim().replace(',', '.') || null,
        unidad: indicator.unidad,
      }),
      'Medición registrada para revisión.',
      () => (this.form = this.emptyForm()),
    );
  }

  review(id: string, state: 'validada' | 'observada') {
    if (!this.canReview() || this.busy()) return;
    this.write(
      this.http.post(`${this.url()}/mediciones/${id}/revision`, {
        estado: state,
        motivo: this.reviewReasons[id]?.trim() || null,
      }),
      'Revisión registrada.',
      () => delete this.reviewReasons[id],
    );
  }

  private emptyForm() {
    return { indicadorId: '', periodo: '', valor: '', denominador: '', evidenciaUrl: '' };
  }

  private write(request: Observable<unknown>, message: string, done: () => void) {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        done();
        this.busy.set(false);
        this.message.set(message);
        this.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.showError(error);
      },
    });
  }

  private showError(error: HttpErrorResponse) {
    const fields = error.error?.errors as Record<string, string[]> | undefined;
    this.error.set(Object.values(fields ?? {})[0]?.[0] ?? error.error?.title ?? 'No pudimos consultar el seguimiento.');
  }
}
