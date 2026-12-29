import { recordar } from '../auth/memoria-vista';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Pei, PeiApi, PeiState, peiStateLabels } from './pei-api';
import { Session } from '../auth/session';
@Component({ imports: [RouterLink], templateUrl: './pei-list.html', styleUrl: './pei-list.css' })
export class PeiList {
  private readonly api = inject(PeiApi);
  private readonly retry = signal(0);
  readonly session = inject(Session);
  readonly stateLabels = peiStateLabels;
  readonly peis = signal<Pei[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly query = signal('');
  readonly deleting = signal<string | null>(null);
  readonly deleteError = signal('');
  readonly type = signal('todos');
  readonly state = signal<PeiState | 'todos'>('todos');
  readonly officialOnly = computed(() => this.state() === 'publicado');
  readonly states = Object.keys(peiStateLabels) as PeiState[];
  readonly filtered = computed(() => {
    const query = this.query().trim().toLocaleLowerCase('es');
    const year = /^\d{4}$/.test(query) ? Number(query) : null;
    return this.peis().filter((p) => {
      const matches =
        year === null
          ? `${p.nombre} ${p.fechaInicio} ${p.fechaFin}`.toLocaleLowerCase('es').includes(query)
          : year >= Number(p.fechaInicio.slice(0, 4)) && year <= Number(p.fechaFin.slice(0, 4));
      return (
        matches &&
        (this.type() === 'todos' || p.tipo === this.type()) &&
        (this.state() === 'todos' || p.estado === this.state())
      );
    });
  });
  constructor() {
    recordar('lista-pei', () => ({
      query: this.query(),
      type: this.type(),
      state: this.state()
    }), previo => {
      this.query.set(previo.query);
      this.type.set(previo.type);
      this.state.set(previo.state);
    });

    effect((cleanup) => {
      const officialOnly = this.officialOnly();
      this.retry();
      this.loading.set(true);
      this.error.set('');
      const request = this.api.list(officialOnly).subscribe({
        next: (data) => {
          this.peis.set(data);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('No pudimos consultar los planes. Vuelve a intentarlo.');
          this.loading.set(false);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }
  load() {
    this.retry.update((value) => value + 1);
  }
  deleteDraft(pei: Pei) {
    if (this.deleting() || !window.confirm(`¿Eliminar el borrador vacío «${pei.nombre}»? Esta acción no se puede deshacer.`)) return;
    this.deleting.set(pei.id);
    this.deleteError.set('');
    this.api.get(pei.id).subscribe({
      next: ({ etag }) => {
        if (!etag) {
          this.deleting.set(null);
          this.deleteError.set('No se obtuvo la revisión vigente. Vuelve a consultar el listado.');
          return;
        }
        this.api.deleteDraft(pei.id, etag).subscribe({
          next: () => { this.deleting.set(null); this.load(); },
          error: (error) => {
            this.deleting.set(null);
            this.deleteError.set(error.error?.title ?? 'No se pudo eliminar el borrador. Consulta el estado actual.');
          },
        });
      },
      error: () => {
        this.deleting.set(null);
        this.deleteError.set('No pudimos consultar la revisión actual del borrador.');
      },
    });
  }
  planRoute(pei: Pei) {
    const path = ['/peis', pei.id];
    return this.officialOnly() ? [...path, 'versiones', pei.versionId] : path;
  }
  tono(estado: string) {
    return estado === 'publicado'
      ? 'chip-ok'
      : estado === 'observado' || estado === 'rechazado'
        ? 'chip-bad'
        : estado === 'borrador'
          ? 'chip-neutral'
          : 'chip-warn';
  }

  /** Situación del plan respecto a la fecha de hoy. */
  vigencia(pei: Pei) {
    const hoy = new Date().toISOString().slice(0, 10);
    if (pei.fechaFin < hoy) return 'Concluido';
    if (pei.fechaInicio > hoy) return 'Aún no inicia';
    return 'En curso';
  }

  period(pei: Pei) {
    return `${pei.fechaInicio.slice(0, 4)} — ${pei.fechaFin.slice(0, 4)}`;
  }
  resetFilters() {
    this.query.set('');
    this.type.set('todos');
    this.state.set('todos');
  }
}
