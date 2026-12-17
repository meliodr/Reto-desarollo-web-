import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { Actividad, Avance, resumen } from '../avance-tablero';
import { poaStateLabels } from '../poa/poa-state';
import { PeiPoa, PeiWorkflowApi } from './pei-workflow-api';

/** Cifras de consulta de un POA; no hay montos: el plan no gestiona presupuesto. */
export interface PoaCifras {
  productos: number;
  actividades: number;
  version: number | null;
  avance: { trimestre: number; verde: number | null; conMeta: number } | null;
}

@Component({
  selector: 'app-pei-poas',
  imports: [DatePipe, RouterLink],
  templateUrl: './pei-poas.html',
  styleUrl: './pei-poas.css',
})
export class PeiPoas {
  private readonly api = inject(PeiWorkflowApi);
  private readonly http = inject(HttpClient);
  readonly peiId = input.required<string>();
  readonly poas = signal<PeiPoa[]>([]);
  readonly cifras = signal<Record<string, PoaCifras | null>>({});
  readonly loading = signal(true);
  readonly error = signal('');
  private readonly attempt = signal(0);

  constructor() {
    effect((cleanup) => {
      this.attempt();
      this.loading.set(true);
      this.error.set('');
      this.cifras.set({});
      const request = this.api.poas(this.peiId()).subscribe({
        next: (poas) => {
          this.poas.set(poas);
          this.loading.set(false);
          for (const poa of poas) this.cargarCifras(poa);
        },
        error: () => {
          this.error.set('No pudimos consultar los POA. Inténtalo de nuevo.');
          this.loading.set(false);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  private cargarCifras(poa: PeiPoa) {
    const url = `/api/v1/poas/${encodeURIComponent(poa.id)}`;
    forkJoin({
      programa: this.http.get<{
        productos: unknown[];
        actividades: Actividad[];
        composiciones: { poaVersion: number | null }[];
      }>(url + '/programacion'),
      ejec: this.http
        .get<{ avances: Avance[] }>(url + '/ejecucion')
        .pipe(catchError(() => of({ avances: [] as Avance[] }))),
    })
      .pipe(
        map(({ programa, ejec }) => {
          const versiones = (programa.composiciones ?? [])
            .map((c) => c.poaVersion)
            .filter((v): v is number => v !== null);
          const trimestres = [1, 2, 3, 4].map((q) => ({
            q,
            r: resumen(programa.actividades, ejec.avances, [], poa.anio, q),
          }));
          const conAvance = (q: number) =>
            ejec.avances.some((x) => {
              const m = Number(x.periodo.slice(5, 7));
              return Number(x.periodo.slice(0, 4)) === poa.anio && m > (q - 1) * 3 && m <= q * 3;
            });
          // Último trimestre con avances registrados; si no hay ninguno, el último con metas.
          const conMeta = trimestres.filter((t) => t.r.poa !== null);
          const ultimo = conMeta.filter((t) => conAvance(t.q)).at(-1) ?? conMeta.at(-1);
          return {
            productos: programa.productos.length,
            actividades: programa.actividades.length,
            version: versiones.length ? Math.max(...versiones) : null,
            avance: ultimo
              ? { trimestre: ultimo.q, verde: ultimo.r.poa, conMeta: ultimo.r.valores.length }
              : null,
          } satisfies PoaCifras;
        }),
        catchError(() => of(null)),
      )
      .subscribe((c) => this.cifras.update((todo) => ({ ...todo, [poa.id]: c })));
  }

  retry() {
    this.attempt.update((attempt) => attempt + 1);
  }

  estado(e: string) {
    return poaStateLabels[e] ?? e;
  }

  tono(e: string) {
    return ['publicado', 'en_ejecucion', 'aprobado'].includes(e)
      ? 'chip-ok'
      : ['rechazado', 'observado'].includes(e)
        ? 'chip-bad'
        : e === 'cerrado'
          ? 'chip-neutral'
          : 'chip-warn';
  }

  semaforo(v: number | null) {
    return v === null
      ? 'var(--subtle)'
      : v >= 90
        ? 'var(--ok)'
        : v >= 70
          ? 'var(--warn)'
          : 'var(--bad)';
  }

  periodLabel(state: string) {
    return state === 'fuera_de_vigencia'
      ? 'Fuera de vigencia'
      : state === 'generada'
        ? 'Generada'
        : state;
  }
}
