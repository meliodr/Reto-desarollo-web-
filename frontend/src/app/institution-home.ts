import { Component, computed, effect, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { Session } from './auth/session';
import { PeiApi, peiStateLabels } from './pei/pei-api';
import { poaStateLabels } from './poa/poa-state';

interface PlanRow {
  id: string;
  versionId?: string;
  name: string;
  detail: string;
  state: string;
  label: string;
  route: string[];
}
interface OperationalPlan {
  id: string;
  anio: number;
  estado: string;
  peiNombre: string | null;
}
const visible = (state: string) =>
  ['en_revision', 'observado', 'corregido', 'aprobado', 'consolidado'].includes(state);

@Component({
  imports: [RouterLink, NgTemplateOutlet],
  template: `
    <section class="overview-heading">
      <div>
        <h1>Tablero institucional</h1>
        <p>Consulta el estado de tus planes y retoma expedientes abiertos.</p>
        <a routerLink="/calendario">Calendario institucional</a>
      </div>
      @if (session.canPlan()) {
        <a class="button button-primary" routerLink="/peis/nuevo"
          >Crear PEI <span aria-hidden="true">↗</span></a
        >
      }
    </section>
    @if (!session.pei() && !session.poa()) {
      <p class="panel empty-state">
        Esta institución tiene los módulos de planificación deshabilitados.
      </p>
    } @else if (loading()) {
      <p class="overview-note" role="status">Consultando planes de la institución…</p>
    } @else {
      <div class="overview-grid">
        <section class="ledger" aria-labelledby="ledger-title">
          <header>
            <h2 id="ledger-title">Estado de los planes</h2>
            <p>Publicación oficial y trabajo en curso</p>
          </header>
          @if (session.pei()) {
            <ng-container
              [ngTemplateOutlet]="module"
              [ngTemplateOutletContext]="{
                $implicit: pei(),
                name: 'Planes estratégicos',
                short: 'PEI',
                url: '/peis',
              }"
            />
          }
          @if (session.poa()) {
            <ng-container
              [ngTemplateOutlet]="module"
              [ngTemplateOutletContext]="{
                $implicit: poa(),
                name: 'Planes operativos',
                short: 'POA',
                url: '/poas',
              }"
            />
          }
          <footer>
            <span><i></i> Publicados</span><span><i></i> Sin publicar</span>
          </footer>
        </section>
        <section class="attention" aria-labelledby="attention-title">
          <h2 id="attention-title">Para dar seguimiento</h2>
          <p>Expedientes en revisión, observados o por publicar.</p>
          @for (row of attention(); track row.route.join('/')) {
            <a class="attention-row" [routerLink]="row.route"
              ><span
                ><strong>{{ row.name }}</strong
                ><small>{{ row.detail }} · {{ row.label }}</small></span
              ><span aria-hidden="true">↗</span></a
            >
          } @empty {
            <p class="quiet">
              {{
                unavailable()
                  ? 'La consulta está incompleta.'
                  : 'No hay expedientes en estos estados.'
              }}
            </p>
          }
          @if (officialPei(); as plan) {
            <h3 class="official-heading">Versión oficial disponible</h3>
            <a class="attention-row" [routerLink]="['/peis', plan.id, 'versiones', plan.versionId]">
              <span><strong>{{ plan.name }}</strong><small>Consultar versión publicada</small></span>
              <span aria-hidden="true">↗</span>
            </a>
          }
        </section>
      </div>
      @if (unavailable()) {
        <p class="notice notice-error" role="alert">
          No se pudieron consultar todos los planes.
          <button class="button button-secondary" (click)="reload()">Reintentar</button>
        </p>
      }
    }
    <ng-template #module let-rows let-name="name" let-short="short" let-url="url">
      <div class="ledger-row">
        <div class="ledger-label">
          <span class="module-code">{{ short }}</span
          ><a [routerLink]="url">{{ name }} <span aria-hidden="true">↗</span></a>
        </div>
        @if (rows !== null) {
          <div class="ledger-count">
            <strong>{{ published(rows) }}</strong><span> de {{ rows.length }} publicados</span>
          </div>
          <div class="ledger-track" aria-hidden="true">
            <i [style.width.%]="rows.length ? (published(rows) * 100) / rows.length : 0"></i>
          </div>
        } @else {
          <p>No disponible</p>
        }
      </div>
    </ng-template>
  `,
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
  readonly unavailable = computed(
    () => (this.session.pei() && !this.pei()) || (this.session.poa() && !this.poa()),
  );
  readonly officialPei = computed(() => this.pei()?.find((row) => row.state === 'publicado'));
  readonly attention = computed(() =>
    [...(this.pei() ?? []), ...(this.poa() ?? [])].filter((row) => visible(row.state)).slice(0, 6),
  );

  constructor() {
    effect((cleanup) => {
      const active = this.session.active();
      this.retry();
      this.pei.set(null);
      this.poa.set(null);
      if (!active) return;
      this.loading.set(true);
      const request = forkJoin({
        pei: active.modulos.pei
          ? this.peiApi.list().pipe(
              map((rows) =>
                rows.map((x) => ({
                  id: x.id,
                  versionId: x.versionId,
                  name: x.nombre,
                  detail: 'PEI',
                  state: x.estado,
                  label: peiStateLabels[x.estado],
                  route: ['/peis', x.id],
                })),
              ),
              catchError(() => of(null)),
            )
          : of(null),
        poa: active.modulos.poa
          ? this.http.get<OperationalPlan[]>('/api/v1/poas').pipe(
              map((rows) =>
                rows.map((x) => ({
                  id: x.id,
                  name: `POA ${x.anio}`,
                  detail: x.peiNombre ?? 'POA autónomo',
                  state: x.estado,
                  label: poaStateLabels[x.estado] ?? x.estado,
                  route: ['/poas', x.id],
                })),
              ),
              catchError(() => of(null)),
            )
          : of(null),
      }).subscribe(({ pei, poa }) => {
        this.pei.set(pei);
        this.poa.set(poa);
        this.loading.set(false);
      });
      cleanup(() => request.unsubscribe());
    });
  }
  published(rows: PlanRow[]) {
    return rows.filter((x) => ['publicado', 'en_ejecucion', 'cerrado'].includes(x.state)).length;
  }
  reload() {
    this.retry.update((x) => x + 1);
  }
}
