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
  styleUrl: './auditoria.css',
  templateUrl: './auditoria.html',
})
export class Auditoria {
  private readonly entidades: Record<string, string> = {
    pei_cambio: 'Cambio estratégico del PEI',
    pei_sucesion: 'Sucesión del PEI',
    poa_modificacion: 'Modificación de producto',
    poa_descarte: 'Descarte de producto',
    poa_reprogramacion: 'Reprogramación',
    poa_continuidad: 'Continuidad de producto',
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
  private readonly campos: Record<string, string> = {
    version_origen: 'Versión de origen del PEI',
    version_destino: 'Versión de destino del PEI',
    version_origen_id: 'Versión de origen del PEI',
    version_vigente: 'Versión vigente del PEI',
    version_propuesta: 'Versión propuesta del PEI',
    version_base: 'Versión base del producto',
    version_producto: 'Versión del producto en el POA',
    version_poa: 'Publicación resultante del POA',
    motivo_decision: 'Motivo de la decisión',
    poa_id: 'POA',
    producto_id: 'Producto',
    anio_destino: 'Año de destino',
    poa_destino: 'POA de destino',
    producto_destino: 'Producto de destino',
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
              campo: this.campos[campo] ?? campo,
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
