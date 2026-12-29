import { Component, computed, effect, inject, signal } from '@angular/core';

import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { Session } from './auth/session';
import { Directorio } from './cuenta/directorio';
import { PeiApi } from './pei/pei-api';

interface PlanRow {
  id: string;
  versionId?: string;
  inicio: number;
  fin: number;
  name: string;
  state: string;
  route: string[];
}
interface OperationalPlan {
  id: string;
  anio: number;
  estado: string;
}
interface Tarea {
  id: string;
  accion: string;
  detalle: string;
  fecha: string;
  ruta: string;
}
import { Actividad, Avance, Medicion, resumen } from './avance-tablero';
interface Solicitud {
  estado: string;
  motivo: string;
  fecha: string;
}
@Component({
  imports: [RouterLink, NgTemplateOutlet, Directorio],
  templateUrl: './institution-home.html',
  styleUrl: './institution-home.css',
})
export class InstitutionHome {
  readonly session = inject(Session);
  private readonly peiApi = inject(PeiApi);
  private readonly http = inject(HttpClient);
  private readonly retry = signal(0);
  readonly loading = signal(true);
  readonly pei = signal<PlanRow[] | null>(null);
  readonly poa = signal<PlanRow[] | null>(null);
  readonly erroresPlanes = signal<string[]>([]);
  readonly erroresDetalle = signal<string[]>([]);
  readonly errores = computed(() => [...this.erroresPlanes(), ...this.erroresDetalle()]);
  readonly unavailable = computed(() => this.erroresPlanes().length > 0);
  readonly sinPei = computed(() => this.errores().some(x => x.includes('PEI')));
  readonly sinPoa = computed(() => this.errores().some(x => x.includes('POA') && !x.includes('reprogramaciones')));
  readonly refrescando = computed(() => this.retry() > 0 && this.loading());
  readonly hoy = new Date();
  readonly year = signal(this.hoy.getFullYear());
  readonly fechaHoy = this.hoy.toLocaleDateString('es-DO', { dateStyle: 'full' });
  readonly fechaCorta = new Intl.DateTimeFormat('es-DO', { day: '2-digit', month: 'short' });
  fecha(value: string) {
    return this.fechaCorta.format(new Date(value.length === 10 ? value + 'T00:00:00' : value));
  }
  readonly elegido = signal<number | null>(null);
  readonly quarter = computed(() => {
    const ultimo = this.year() === this.hoy.getFullYear() ? Math.floor(this.hoy.getMonth() / 3) : 4;
    return (
      this.elegido() ??
      this.trimestres()
        .filter((t) => t.q <= ultimo && (t.pei !== null || t.poa !== null))
        .at(-1)?.q ??
      Math.min(4, ultimo + 1)
    );
  });
  readonly planes = computed(() => [...(this.pei() ?? []), ...(this.poa() ?? [])]);
  readonly years = computed(() =>
    [
      ...new Set([
        this.hoy.getFullYear(),
        ...this.planes().flatMap((p) =>
          Array.from({ length: Math.min(5, p.fin - p.inicio + 1) }, (_, i) => p.inicio + i),
        ),
      ]),
    ].sort((a, b) => b - a),
  );
  readonly actuales = computed(() =>
    this.planes().filter((p) => p.inicio <= this.year() && p.fin >= this.year()),
  );
  readonly bandeja = signal<Tarea[] | null>(null);
  /** Avisos que piden una acción; los de consulta son informativos. */
  readonly pendientes = computed(
    () => (this.bandeja() ?? []).filter((t) => !t.accion.startsWith('Consultar')).length,
  );
  readonly estrategico = computed(() =>
    this.actuales().find((p) => p.versionId && p.state === 'publicado'),
  );
  readonly operativo = computed(() =>
    this.actuales().find(
      (p) => !p.versionId && ['publicado', 'en_ejecucion', 'cerrado'].includes(p.state),
    ),
  );
  readonly seguimiento = computed(() => [
    '/peis',
    this.estrategico()?.id,
    'versiones',
    this.estrategico()?.versionId,
    'seguimiento',
  ]);
  readonly ejecucion = computed(() => ['/poas', this.operativo()?.id, 'ejecucion']);
  readonly detalle = signal<{
    mediciones: Medicion[];
    actividades: Actividad[];
    avances: Avance[];
    solicitudes: Solicitud[];
  } | null>(null);
  readonly trimestres = computed(() => {
    const d = this.detalle();
    return [1, 2, 3, 4].map((q) =>
      resumen(this.sinPoa() ? [] : d?.actividades ?? [], d?.avances ?? [], d?.mediciones ?? [], this.year(), q),
    );
  });
  readonly hayResultados = computed(() =>
    this.trimestres().some((t) => t.pei !== null || t.poa !== null),
  );
  readonly corte = computed(() => this.trimestres()[this.quarter() - 1]);
  readonly estados = computed(() => {
    const valores = this.corte().valores;
    return [
      valores.filter((v) => v >= 90).length,
      valores.filter((v) => v >= 70 && v < 90).length,
      valores.filter((v) => v < 70).length,
    ];
  });
  readonly fechas = computed(() => {
    const hoy = new Date(this.hoy.getFullYear(), this.hoy.getMonth(), this.hoy.getDate());
    const fin = new Date(hoy);
    fin.setDate(fin.getDate() + 30);
    return (this.detalle()?.actividades ?? [])
      .filter((a) => {
        const fecha = new Date(a.fin + 'T00:00:00');
        return fecha >= hoy && fecha <= fin;
      })
      .sort((a, b) => a.fin.localeCompare(b.fin));
  });
  readonly movimientos = computed(() => {
    const d = this.detalle();
    if (!d) return [];
    return [
      ...d.mediciones
        .filter((m) => Number(m.fin.slice(0, 4)) === this.year())
        .map((m) => ({
          fecha: m.registradaEn,
          tipo: 'Medición PEI',
          nombre: m.indicador,
          route: this.seguimiento(),
        })),
      ...d.avances.map((a) => ({
        fecha: a.registradaEn,
        tipo: 'Avance POA',
        nombre: d.actividades.find((x) => x.id === a.actividadId)?.nombre ?? 'Actividad',
        route: this.ejecucion(),
      })),
      ...d.solicitudes.map((x) => ({
        fecha: x.fecha,
        tipo: 'Reprogramación',
        nombre: x.motivo,
        route: this.ejecucion(),
      })),
    ]
      .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha))
      .slice(0, 4);
  });

  constructor() {
    effect((cleanup) => {
      const active = this.session.active();
      this.retry();

      const errores: string[] = [];
      this.erroresPlanes.set([]);
      this.bandeja.set(null);
      this.pei.set(null);
      this.poa.set(null);
      if (!active) return;
      this.loading.set(true);
      const request = forkJoin({
        tareas: this.http.get<Tarea[]>('/api/v1/bandeja').pipe(catchError(() => of(null))),
        pei: this.session.pei()
          ? this.peiApi.list().pipe(
              map((rows) =>
                rows.map((x) => ({
                  id: x.id,
                  versionId: x.versionId,
                  inicio: Number(x.fechaInicio.slice(0, 4)),
                  fin: Number(x.fechaFin.slice(0, 4)),
                  name: x.nombre,
                  state: x.estado,
                  route: ['/peis', x.id],
                })),
              ),
              this.registrarFallo('planes PEI', errores),
            )
          : of(null),
        poa: this.session.poa()
          ? this.http.get<OperationalPlan[]>('/api/v1/poas').pipe(
              map((rows) =>
                rows.map((x) => ({
                  id: x.id,
                  name: `POA ${x.anio}`,
                  inicio: x.anio,
                  fin: x.anio,
                  state: x.estado,
                  route: ['/poas', x.id],
                })),
              ),
              this.registrarFallo('planes POA', errores),
            )
          : of(null),
      }).subscribe(({ pei, poa, tareas }) => {
        this.erroresPlanes.set(errores);
        this.bandeja.set(tareas);
        this.pei.set(pei);
        this.poa.set(poa);
        this.loading.set(false);
      });
      cleanup(() => request.unsubscribe());
    });

    effect((cleanup) => {
      const pe = this.estrategico(),
        po = this.operativo();
      this.retry();
      this.session.active();
      this.elegido.set(null);
      this.detalle.set(null);
      this.erroresDetalle.set([]);
      const errores: string[] = [];
      if (this.loading()) return;
      const url = `/api/v1/poas/${po?.id}`;
      const sub = forkJoin({
        mediciones: pe
          ? this.http.get<Medicion[]>(`/api/v1/pei-versiones/${pe.versionId}/seguimiento`).pipe(this.registrarFallo('mediciones PEI', errores))
          : of([]),
        programa: po
          ? this.http.get<{ actividades: Actividad[] }>(url + '/programacion').pipe(this.registrarFallo('programación POA', errores))
          : of({ actividades: [] }),
        ejec: po ? this.http.get<{ avances: Avance[] }>(url + '/ejecucion').pipe(this.registrarFallo('ejecución POA', errores)) : of({ avances: [] }),
        solicitudes: po ? this.http.get<Solicitud[]>(url + '/reprogramaciones').pipe(this.registrarFallo('reprogramaciones POA', errores)) : of([]),
      }).subscribe(({ mediciones, programa, ejec, solicitudes }) => {
        this.erroresDetalle.set(errores);
        this.detalle.set({
          mediciones: mediciones ?? [],
          actividades: programa?.actividades ?? [],
          avances: ejec?.avances ?? [],
          solicitudes: solicitudes ?? [],
        });
      });
      cleanup(() => sub.unsubscribe());
    });
  }
  // Cada lote conserva sus propios fallos. Una respuesta cancelada no modifica la vista.
  private registrarFallo(nombre: string, errores: string[]) {
    return <T>(source: Observable<T>) => source.pipe(catchError(error => {
      errores.push(error.status === 403 ? nombre + ' (sin permiso)' : nombre);
      return of(null);
    }));
  }

  reload() {
    this.retry.update((x) => x + 1);
  }
}
