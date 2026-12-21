import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, forkJoin, map, of } from 'rxjs';
import { Session } from '../auth/session';
import { Pei, PeiApi, peiStateLabels } from '../pei/pei-api';
import { poaStateLabels } from '../poa/poa-state';

interface MedicionResumen {
  estado: string;
  cumple: boolean | null;
}
interface PoaFila {
  id: string;
  anio: number;
  estado: string;
  fechaInicio: string;
  fechaFin: string;
  peiNombre: string | null;
}
interface PeiSeguimiento {
  pei: Pei;
  mediciones: MedicionResumen[] | null;
}

/** Punto de entrada al seguimiento de PEI y POA según los módulos y el rol de la cuenta. */
@Component({
  imports: [RouterLink],
  styles: `
    :host { display: block; container-type: inline-size; }
    .plan {
      display: grid;
      padding: 1rem 0;
      border-block-start: 1px solid var(--line);
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 0.6rem 1rem;
    }
    .plan-nombre { display: grid; gap: .2rem; overflow-wrap: anywhere; }
    .plan-nombre span, .plan-nota { color: var(--muted); font-size: .875rem; }
    .plan-nota { margin: 0; grid-column: 1 / -1; }
    .plan .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      justify-content: flex-end;
    }
    .plan .metricas {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .accesos {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
      gap: 0.75rem;
    }
    @container (max-width: 670px) {
      .plan {
        grid-template-columns: 1fr;
      }
      .plan .acciones {
        justify-content: flex-start;
      }
    }
  `,
  template: `
    <section class="vista" aria-labelledby="seg-titulo">
      <header class="vista-encabezado">
        <div>
          <h1 id="seg-titulo">Seguimiento</h1>
          <p>
            Consulta las mediciones del PEI, los avances del POA y las revisiones de tu rol.
          </p>
        </div>
      </header>

      @if (error()) {
        <p class="notice notice-error" role="alert">
          No se pudieron consultar todos los planes.
          <button type="button" class="text-button" (click)="recargar()">Reintentar</button>
        </p>
      }

      <div class="kpi-grid">
        @if (session.pei()) {
          <div class="glass kpi kpi-destacado">
            <span class="kpi-etiqueta">Mediciones PEI que cumplen</span>
            <span class="kpi-valor"
              >{{ medicionesDisponibles() ? (totales().cumplen ?? '—') : '—' }}<small>{{ medicionesDisponibles() && totales().cumplen !== null ? '%' : '' }}</small></span
            >
            <span class="kpi-nota">{{ peiError() ? 'Consulta incompleta' : peis() === null ? 'Consultando…' : totales().validadas + ' mediciones validadas' }}</span>
          </div>
          <div class="glass kpi">
            <span class="kpi-etiqueta">Mediciones por revisar</span>
            <span class="kpi-valor">{{ medicionesDisponibles() ? totales().pendientes : '—' }}</span>
            <span class="kpi-nota">{{ peiError() ? 'Consulta incompleta' : peis() === null ? 'Consultando…' : totales().observadas + (totales().observadas === 1 ? ' observada' : ' observadas') }}</span>
          </div>
        }
        @if (session.poa()) {
          <div class="glass kpi">
            <span class="kpi-etiqueta">POA en curso</span>
            <span class="kpi-valor">{{ poas() === null || poaError() ? '—' : poasActivos().length }}</span>
            <span class="kpi-nota">{{ poaError() ? 'Consulta no disponible' : poas() === null ? 'Consultando…' : 'de ' + poas()?.length + ' registrados' }}</span>
          </div>
        }
      </div>

      @if (session.pei()) {
        <section class="glass seccion" aria-labelledby="seg-pei">
          <div class="seccion-titulo">
            <h2 id="seg-pei">Planes estratégicos</h2>
            <span>Mediciones de cada versión publicada</span>
          </div>
          @if (peis(); as lista) {
            <ul class="lista-tarjetas">
              @for (item of lista; track item.pei.id) {
                <li class="plan">
                  <div class="plan-nombre">
                    <strong>{{ item.pei.nombre }}</strong>
                    <span>
                      {{ item.pei.fechaInicio.slice(0, 4) }}–{{ item.pei.fechaFin.slice(0, 4) }} ·
                      {{ estadoPei(item.pei.estado) }}</span
                    >
                  </div>
                  <div class="acciones">
                    <a
                      class="button button-primary"
                      [routerLink]="[
                        '/peis',
                        item.pei.id,
                        'versiones',
                        item.pei.versionId,
                        'seguimiento',
                      ]"
                      >Ver mediciones</a
                    >
                    <a class="button button-secondary" [routerLink]="['/peis', item.pei.id]"
                      >Abrir PEI</a
                    >
                  </div>
                  @if (item.mediciones; as m) {
                    <div class="metricas">
                      <span class="chip chip-ok">Validadas · {{ contar(m, 'validada') }}</span>
                      <span class="chip chip-warn">Pendientes · {{ contar(m, 'pendiente') }}</span>
                      <span class="chip chip-bad">Observadas · {{ contar(m, 'observada') }}</span>
                    </div>
                  } @else {
                    <p class="plan-nota">No se pudieron consultar las mediciones de este plan.</p>
                  }
                </li>
              } @empty {
                <li class="vacio">{{ peiError() ? 'Consulta de PEI no disponible.' : 'No hay planes estratégicos publicados para dar seguimiento.' }}</li>
              }
            </ul>
          } @else {
            <p role="status">Consultando planes estratégicos…</p>
          }
        </section>
      }

      @if (session.poa()) {
        <section class="glass seccion" aria-labelledby="seg-poa">
          <div class="seccion-titulo">
            <h2 id="seg-poa">Planes operativos</h2>
            <span>Avances, evidencias y cierres</span>
          </div>
          @if (poas(); as lista) {
            <ul class="lista-tarjetas">
              @for (p of lista; track p.id) {
                <li class="plan">
                  <div class="plan-nombre">
                    <strong>POA {{ p.anio }}</strong>
                    <span
                      >{{ estadoPoa(p.estado) }}
                      @if (p.peiNombre) {
                        · {{ p.peiNombre }}
                      }
                    </span>
                  </div>
                  <div class="acciones">
                    <a class="button button-primary" [routerLink]="['/poas', p.id, 'ejecucion']"
                      >Avances y evidencias</a
                    >
                    <a class="button button-secondary" [routerLink]="['/poas', p.id]"
                      >Programación</a
                    >
                  </div>
                </li>
              } @empty {
                <li class="vacio">{{ poaError() ? 'Consulta de POA no disponible.' : 'No hay planes operativos registrados.' }}</li>
              }
            </ul>
          } @else {
            <p role="status">Consultando planes operativos…</p>
          }
        </section>
      }

      @if (accesos().length) {
        <section class="glass seccion" aria-labelledby="seg-accesos">
          <div class="seccion-titulo"><h2 id="seg-accesos">Revisiones de tu rol</h2></div>
          <div class="accesos">
            @for (a of accesos(); track a.ruta) {
              <a class="tarjeta-enlace" [routerLink]="a.ruta">
                <strong>{{ a.titulo }}</strong>
                <span>{{ a.nota }}</span>
              </a>
            }
          </div>
        </section>
      }
    </section>
  `,
})
export class Seguimiento {
  readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  private readonly peiApi = inject(PeiApi);
  private readonly revision = signal(0);
  readonly peis = signal<PeiSeguimiento[] | null>(null);
  readonly poas = signal<PoaFila[] | null>(null);
  readonly peiError = signal(false);
  readonly poaError = signal(false);
  readonly error = computed(() => this.peiError() || this.poaError());
  readonly medicionesDisponibles = computed(() => this.peis() !== null && !this.peiError());

  readonly poasActivos = computed(() =>
    (this.poas() ?? []).filter((p) => ['publicado', 'en_ejecucion', 'aprobado'].includes(p.estado)),
  );
  readonly totales = computed(() => {
    const todas = (this.peis() ?? []).flatMap((p) => p.mediciones ?? []);
    const validadas = todas.filter((m) => m.estado === 'validada' && m.cumple !== null);
    return {
      validadas: validadas.length,
      cumplen: validadas.length
        ? Math.round((validadas.filter((m) => m.cumple).length * 100) / validadas.length)
        : null,
      pendientes: todas.filter((m) => m.estado === 'pendiente').length,
      observadas: todas.filter((m) => m.estado === 'observada').length,
    };
  });
  readonly accesos = computed(() => {
    const rol = this.session.active()?.rol;
    const lista: { titulo: string; nota: string; ruta: string }[] = [];
    if (this.session.poa()) {
      lista.push({
        titulo: 'Informe del POA',
        nota: 'Cumplimiento por área, trimestre y estado',
        ruta: '/poas/informe',
      });
      if (rol === 'DirectorPlanificacion')
        lista.push({
          titulo: 'Evidencias pendientes de cierre',
          nota: 'Validar o regularizar evidencias presentadas',
          ruta: '/poas/pendientes-de-cierre',
        });
      if (rol === 'DirectorArea')
        lista.push({
          titulo: 'Conformidad de participación',
          nota: 'Cambios de participantes que esperan tu conformidad',
          ruta: '/poas/conformidades',
        });
    }
    lista.push({
      titulo: 'Avisos y tareas',
      nota: 'Todo lo que espera una acción tuya',
      ruta: '/avisos',
    });
    return lista;
  });

  constructor() {
    effect((cleanup) => {
      const activa = this.session.active();
      this.revision();
      this.peis.set(null);
      this.poas.set(null);
      this.peiError.set(false);
      this.poaError.set(false);
      if (!activa) return;
      const subs: Subscription[] = [];
      if (this.session.pei()) {
        subs.push(
          this.peiApi
            .list()
            .pipe(
              map((rows) => rows.filter((p) => p.estado === 'publicado')),
              catchError(() => {
                this.peiError.set(true);
                return of([] as Pei[]);
              }),
            )
            .subscribe((publicados) => {
              if (!publicados.length) return this.peis.set([]);
              const consultas = publicados.map((pei) =>
                this.http
                  .get<MedicionResumen[]>(`/api/v1/pei-versiones/${pei.versionId}/seguimiento`)
                  .pipe(
                    map((mediciones) => ({ pei, mediciones })),
                    catchError(() => of({ pei, mediciones: null })),
                  ),
              );
              subs.push(
                forkJoin(consultas).subscribe((r) => {
                  this.peiError.set(r.some((item) => item.mediciones === null));
                  this.peis.set(r);
                }),
              );
            }),
        );
      }
      if (this.session.poa()) {
        subs.push(
          this.http.get<PoaFila[]>('/api/v1/poas').subscribe({
            next: (rows) => this.poas.set([...rows].sort((a, b) => b.anio - a.anio)),
            error: () => {
              this.poaError.set(true);
              this.poas.set([]);
            },
          }),
        );
      }
      cleanup(() => subs.forEach((s) => s.unsubscribe()));
    });
  }

  recargar() {
    this.revision.update((v) => v + 1);
  }
  contar(m: MedicionResumen[], estado: string) {
    return m.filter((x) => x.estado === estado).length;
  }
  estadoPei(e: string) {
    return peiStateLabels[e as keyof typeof peiStateLabels] ?? e;
  }
  estadoPoa(e: string) {
    return poaStateLabels[e] ?? e;
  }
}
