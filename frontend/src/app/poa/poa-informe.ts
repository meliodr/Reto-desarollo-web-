import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import { Session } from '../auth/session';
import type { Programacion, SeguimientoActividad } from './poa-programacion';
import { poaStateLabels, tieneSeguimientoPoa } from './poa-state';

@Component({
  selector: 'sisplan-poa-informe',
  imports: [DatePipe, RouterLink],
  templateUrl: './poa-informe.html',
  styles: `
    .explicacion { margin-bottom: 16px; }
    table { min-width: 42rem; }
    th, td { padding: 10px 12px; font-size: 13px; overflow-wrap: anywhere; }
    th { white-space: normal; letter-spacing: normal; }
    th[scope='row'] { background: none; }
    .cifra { text-align: right; font-variant-numeric: tabular-nums; }

    @media print {
      .no-imprimir { display: none !important; }
      .table-scroll { overflow: visible; }
      table { min-width: 0; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
      th, td { color: black; border-color: #bbb; }
    }
  `,
})
export class PoaInforme {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);
  readonly labels = poaStateLabels;
  readonly tieneSeguimiento = tieneSeguimientoPoa;

  readonly informe = toSignal(this.route.paramMap.pipe(
    switchMap((params) => {
      const url = `/api/v1/poas/${encodeURIComponent(params.get('id')!)}`;
      return forkJoin({
        programacion: this.http.get<Programacion>(`${url}/programacion`),
        seguimiento: this.http.get<SeguimientoActividad[]>(`${url}/seguimiento`),
      }).pipe(
        map(({ programacion, seguimiento }) => {
          const productos = new Map(programacion.productos.map((producto) => [producto.id, producto.nombre]));
          const resultados = new Map(seguimiento.map((resultado) => [resultado.actividadId, resultado]));
          const filas = programacion.actividades.map((actividad) => ({
            ...actividad,
            producto: productos.get(actividad.productoId),
            resultado: resultados.get(actividad.id),
          }));
          return { tipo: 'listo' as const, plan: programacion.plan, filas };
        }),
        catchError((error: HttpErrorResponse) => of({
          tipo: 'error' as const,
          mensaje: error.error?.title ?? 'No se pudo consultar el informe del POA.',
        })),
        startWith({ tipo: 'cargando' as const }),
      );
    }),
  ), { initialValue: { tipo: 'cargando' as const } });

  imprimir() {
    window.print();
  }
}
