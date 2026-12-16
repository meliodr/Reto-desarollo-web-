import { DatePipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';

interface EventoAuditoria {
  id: number;
  emisor: string;
  sujeto: string;
  accion: 'INSERT' | 'UPDATE' | 'DELETE';
  entidad: string;
  referencia: string;
  fecha: string;
}

@Component({
  imports: [DatePipe],
  styles: `
    td small {
      display: block;
      margin-top: 0.2rem;
      color: var(--subtle);
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }
    .aud-fecha {
      white-space: nowrap;
    }
    .aud-sujeto {
      font-size: 0.9375rem;
      word-break: break-all;
    }
    td .button {
      white-space: nowrap;
    }
    .aud-ref {
      font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
      font-size: 0.875rem;
      color: var(--muted);
      word-break: break-all;
      min-width: 11rem;
    }
  `,
  template: `
    <div class="page-heading"><h1>Historial de auditoría</h1></div>
    @if (events().length) {
      <div class="panel table-scroll" role="region" aria-label="Cambios registrados" tabindex="0">
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Cuenta</th>
              <th>Acción</th>
              <th>Entidad</th>
              <th>Referencia</th>
              <th>Cambios</th>
            </tr>
          </thead>
          <tbody>
            @for (event of events(); track event.id) {
              <tr>
                <td class="aud-fecha">
                  {{ event.fecha | date: 'dd/MM/yyyy' : '-0400'
                  }}<small>{{ event.fecha | date: 'HH:mm:ss' : '-0400' }} (UTC−4)</small>
                </td>
                <td>
                  <span class="aud-sujeto">{{ event.sujeto }}</span><small>{{
                    event.emisor
                  }}</small>
                </td>
                <td>{{ actions[event.accion] }}</td>
                <td>
                  {{ entidadNombre(event.entidad) }}<small>{{ event.entidad }}</small>
                </td>
                <td class="aud-ref">{{ event.referencia }}</td>
                <td>
                  <button
                    class="button button-secondary"
                    type="button"
                    [attr.aria-expanded]="selected() === event.id"
                    (click)="compare(event.id)"
                  >
                    {{ selected() === event.id ? 'Ocultar' : 'Comparar' }}
                  </button>
                  @if (selected() === event.id) {
                    @if (detailError()) {
                      <p role="alert">No se pudo consultar el cambio.</p>
                    } @else if (changes(); as rows) {
                      @for (row of rows; track row.campo) {
                        <p>
                          <strong>{{ row.campo }}</strong>: {{ row.antes }} → {{ row.despues }}
                        </p>
                      } @empty {
                        <p>Sin campos comparables.</p>
                      }
                    } @else {
                      <p role="status">Consultando…</p>
                    }
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    @if (loading()) {
      <p role="status">Consultando historial…</p>
    } @else if (error()) {
      <p class="notice notice-error" role="alert">
        No se pudo consultar el historial de esta institución.
      </p>
      <button class="button button-secondary" type="button" (click)="load()">Reintentar</button>
    } @else if (!events().length) {
      <p>Aún no se han registrado cambios en esta institución.</p>
    } @else if (hasMore()) {
      <button class="button button-secondary" type="button" (click)="load()">
        Ver cambios anteriores
      </button>
    }
  `,
})
export class Auditoria {
  private readonly entidades: Record<string, string> = {
    pei_version: 'Versión del PEI',
    pei_transicion: 'Cambio de estado del PEI',
    pei_medicion_oficial: 'Medición del PEI',
    eje: 'Eje estratégico',
    eje_version: 'Versión de eje',
    objetivo: 'Objetivo',
    indicador: 'Indicador',
    poa: 'POA',
    poa_transicion: 'Cambio de estado del POA',
    poa_producto: 'Producto del POA',
    poa_actividad: 'Actividad del POA',
    poa_ejecucion: 'Avance del POA',
    poa_evidencia: 'Evidencia',
    poa_evidencia_revision: 'Revisión de evidencia',
    calendario_trimestral: 'Calendario trimestral',
    calendario_aprobado: 'Aprobación de calendario',
    membresia: 'Membresía',
  };
  entidadNombre(entidad: string) {
    return this.entidades[entidad] ?? entidad.replaceAll('_', ' ');
  }

  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly events = signal<EventoAuditoria[]>([]);
  readonly error = signal(false);
  readonly loading = signal(false);
  readonly hasMore = signal(false);
  readonly actions = { INSERT: 'Creación', UPDATE: 'Actualización', DELETE: 'Eliminación' };

  readonly selected = signal<number | null>(null);
  readonly changes = signal<{ campo: string; antes: string; despues: string }[] | null>(null);
  readonly detailError = signal(false);
  private detailRequest?: import('rxjs').Subscription;
  compare(id: number) {
    this.detailRequest?.unsubscribe();
    this.changes.set(null);
    this.detailError.set(false);
    if (this.selected() === id) {
      this.selected.set(null);
      return;
    }
    this.selected.set(id);
    const mostrar = (value: unknown) =>
      value == null ? '—' : typeof value === 'string' ? value : JSON.stringify(value);
    this.detailRequest = this.http
      .get<Record<string, { anterior: unknown; nuevo: unknown }>>(`/api/v1/auditoria/${id}`)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) =>
          this.changes.set(
            Object.entries(data).map(([campo, v]) => ({
              campo,
              antes: mostrar(v.anterior),
              despues: mostrar(v.nuevo),
            })),
          ),
        error: () => this.detailError.set(true),
      });
  }

  constructor() {
    this.load();
  }

  load() {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set(false);
    const cursor = this.events().at(-1)?.id;
    const params = cursor ? new HttpParams().set('antesDe', cursor) : undefined;
    this.http
      .get<EventoAuditoria[]>('/api/v1/auditoria', { params })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (page) => {
          this.events.update((events) => [...events, ...page]);
          this.hasMore.set(page.length === 100);
        },
        error: () => this.error.set(true),
      });
  }
}
