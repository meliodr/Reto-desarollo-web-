import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { Session } from './auth/session';

interface Ventana {
  id: string;
  tipo: 'poa' | 'pei';
  anioInicio: number;
  anioFin: number;
  estado: 'propuesta' | 'autorizada';
  comentario: string | null;
}

@Component({
  imports: [FormsModule],
  template: `
    <section class="page-heading">
      <div>
        <h1>Ventanas de formulación</h1>
        <p>La autorización permite formular o importar planes dentro del intervalo.</p>
      </div>
    </section>
    @if (error()) {
      <p class="notice notice-error" role="alert">{{ error() }}</p>
    }
    @if (notice()) {
      <p class="notice notice-success" role="status">{{ notice() }}</p>
    }
    @if (puedeProponer) {
      <form class="panel form-section-body" (ngSubmit)="proponer()">
        <h2>Proponer período</h2>
        <label for="ventana-tipo">Tipo de plan</label>
        <select id="ventana-tipo" name="tipo" [(ngModel)]="tipo">
          <option value="poa">POA</option>
          <option value="pei">PEI</option>
        </select>
        <label for="ventana-inicio">Año inicial</label>
        <input
          id="ventana-inicio"
          name="inicio"
          type="number"
          min="1"
          max="9999"
          required
          [(ngModel)]="inicio"
        />
        <label for="ventana-fin">Año final</label>
        <input
          id="ventana-fin"
          name="fin"
          type="number"
          min="1"
          max="9999"
          required
          [(ngModel)]="fin"
        />
        <button class="button button-primary" type="submit" [disabled]="saving()">
          Proponer ventana
        </button>
      </form>
    }
    <section class="panel" aria-label="Propuestas de ventanas">
      <h2>Ventanas registradas</h2>
      @if (loading()) {
        <p role="status">Consultando ventanas…</p>
      } @else if (!windows().length) {
        <p>No hay ventanas registradas.</p>
      } @else {
        <ul>
          @for (w of windows(); track w.id) {
            <li>
              <strong>{{ w.tipo.toUpperCase() }} · {{ w.anioInicio }}–{{ w.anioFin }}</strong>
              <span> — {{ w.estado === 'autorizada' ? 'Autorizada' : 'Pendiente' }}</span>
              @if (w.comentario) {
                <p>Comentario: {{ w.comentario }}</p>
              }
              @if (
                w.estado === 'propuesta' && session.active()?.rol === 'AdministradorInstitucional'
              ) {
                <form (ngSubmit)="comentar(w)">
                  <label [for]="'comentario-' + w.id">Comentario institucional</label>
                  <input
                    [id]="'comentario-' + w.id"
                    [name]="'comentario-' + w.id"
                    [(ngModel)]="comments[w.id]"
                    maxlength="2000"
                    required
                  />
                  <button class="button button-secondary" type="submit" [disabled]="saving()">
                    Guardar comentario
                  </button>
                </form>
              }
              @if (w.estado === 'propuesta' && session.active()?.rol === 'DirectorPlanificacion') {
                <button
                  class="button button-primary"
                  type="button"
                  (click)="autorizar(w)"
                  [disabled]="saving()"
                >
                  Autorizar
                </button>
              }
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class VentanasFormulacionPage {
  readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  readonly windows = signal<Ventana[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly comments: Record<string, string> = {};
  tipo: 'poa' | 'pei' = 'poa';
  inicio = new Date().getFullYear();
  fin = this.inicio;
  get puedeProponer() {
    return ['AnalistaPlanificacion', 'DirectorPlanificacion'].includes(
      this.session.active()?.rol ?? '',
    );
  }

  constructor() {
    this.load();
  }
  load() {
    this.loading.set(true);
    this.http.get<Ventana[]>('/api/v1/ventanas-formulacion').subscribe({
      next: (rows) => {
        this.windows.set(rows);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se pudieron consultar las ventanas.');
        this.loading.set(false);
      },
    });
  }
  proponer() {
    if (
      !this.puedeProponer ||
      !Number.isInteger(this.inicio) ||
      !Number.isInteger(this.fin) ||
      this.inicio < 1 ||
      this.fin < this.inicio ||
      this.fin > 9999
    )
      return;
    this.send(() =>
      this.http.post<Ventana>('/api/v1/ventanas-formulacion', {
        tipo: this.tipo,
        anioInicio: this.inicio,
        anioFin: this.fin,
      }),
    );
  }
  comentar(w: Ventana) {
    const comentario = this.comments[w.id]?.trim();
    if (!comentario || this.session.active()?.rol !== 'AdministradorInstitucional') return;
    this.send(() =>
      this.http.patch<Ventana>(`/api/v1/ventanas-formulacion/${w.id}/comentario`, { comentario }),
    );
  }
  autorizar(w: Ventana) {
    if (this.session.active()?.rol !== 'DirectorPlanificacion') return;
    this.send(() => this.http.post<Ventana>(`/api/v1/ventanas-formulacion/${w.id}/autorizar`, {}));
  }
  private send(request: () => Observable<Ventana>) {
    this.error.set('');
    this.notice.set('');
    this.saving.set(true);
    request().subscribe({
      next: (row) => {
        this.windows.update((rows) =>
          rows.some((x) => x.id === row.id)
            ? rows.map((x) => (x.id === row.id ? row : x))
            : [row, ...rows],
        );
        this.notice.set('Ventana actualizada.');
        this.saving.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.error.set(e.error?.title ?? 'No se pudo guardar la ventana.');
        this.saving.set(false);
      },
    });
  }
}
