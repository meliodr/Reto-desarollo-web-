import { BorradorRecuperado, conTexto, conservarBorrador } from './auth/borradores-memoria';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
  imports: [FormsModule, BorradorRecuperado],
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
    @if (consultaFallida()) {
      <p class="notice notice-error" role="alert">No se pudieron consultar las ventanas.
        <button type="button" class="text-button" (click)="load()">Reintentar</button>
      </p>
    }
    @if (saving()) {
      <p role="status">{{ progreso }}</p>
    }
    @if (notice()) {
      <p class="notice notice-success" role="status">{{ notice() }}</p>
    }
    @if (puedeProponer) {
      <form class="panel propuesta" (input)="validacion.set('')" (ngSubmit)="proponer()">
        <h2>Proponer período</h2>
        <div class="field"><label for="ventana-tipo">Tipo de plan</label>
        <select id="ventana-tipo" name="tipo" [(ngModel)]="tipo">
          <option value="poa">POA</option>
          <option value="pei">PEI</option>
        </select></div>
        <div class="field"><label for="ventana-inicio">Año inicial</label>
        <input
          id="ventana-inicio"
          name="inicio"
          type="number"
          [attr.aria-invalid]="validacion() ? true : null"
          [attr.aria-describedby]="validacion() ? 'error-periodo' : null"
          min="1"
          max="9999"
          required
          [(ngModel)]="inicio"
        /></div>
        <div class="field"><label for="ventana-fin">Año final</label>
        <input
          id="ventana-fin"
          name="fin"
          type="number"
          [attr.aria-invalid]="validacion() ? true : null"
          [attr.aria-describedby]="validacion() ? 'error-periodo' : null"
          min="1"
          max="9999"
          required
          [(ngModel)]="fin"
        /></div>
        <button class="button button-primary" type="submit" [disabled]="saving() || loading() || consultaFallida()">
          Proponer ventana
        </button>
        @if (validacion()) {
          <p role="alert" class="validacion" id="error-periodo">{{ validacion() }}</p>
        }
        @if (modificado() && !saving()) {
          <button class="text-button descartar" type="button" (click)="descartar()">Descartar cambios</button>
        }
      </form>
    }
    <section class="panel" aria-label="Propuestas de ventanas">
      <h2>Ventanas registradas</h2>
      @if (loading()) {
        <p role="status">Consultando ventanas…</p>
      } @else if (!consultaFallida() && !windows().length) {
        <p>No hay ventanas registradas.</p>
      } @else if (!consultaFallida()) {
        <sisplan-borrador-recuperado [de]="borradorComentarios" (descartar)="comments = {}; borradorComentarios.limpiar()" />
        <ul>
          @for (w of windows(); track w.id) {
            <li>
              <strong>{{ w.tipo.toUpperCase() }} · {{ w.anioInicio }}–{{ w.anioFin }}</strong>
              <span class="estado" [class.autorizada]="w.estado === 'autorizada'">{{ w.estado === 'autorizada' ? 'Autorizada' : 'Pendiente' }}</span>
              @if (w.comentario) {
                <p>Comentario: {{ w.comentario }}</p>
              }
              @if (
                w.estado === 'propuesta' && session.active()?.rol === 'AdministradorInstitucional'
              ) {
                <form (ngSubmit)="comentar(w)">
                  <div class="field"><label [for]="'comentario-' + w.id">Comentario institucional</label>
                  <input
                    [id]="'comentario-' + w.id"
                    [name]="'comentario-' + w.id"
                    [(ngModel)]="comments[w.id]"
                    maxlength="2000"
                    required
                  /></div>
                  <button class="button button-secondary" type="submit" [disabled]="saving() || loading() || consultaFallida()">
                    Guardar comentario
                  </button>
                </form>
              }
              @if (w.estado === 'propuesta' && session.active()?.rol === 'DirectorPlanificacion') {
                <button
                  class="button button-primary"
                  type="button"
                  (click)="autorizar(w)"
                  [disabled]="saving() || loading() || consultaFallida()"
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
  styleUrl: './ventanas-formulacion.css',
})
export class VentanasFormulacionPage {
  readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly validacion = signal('');
  readonly consultaFallida = signal(false);
  progreso = '';
  readonly windows = signal<Ventana[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  comments: Record<string, string> = {};
  tipo: 'poa' | 'pei' = 'poa';
  inicio = new Date().getFullYear();
  fin = this.inicio;
  get puedeProponer() {
    return ['AnalistaPlanificacion', 'DirectorPlanificacion'].includes(
      this.session.active()?.rol ?? '',
    );
  }

  private readonly original = this.periodo();

  private periodo() {
    return {tipo: this.tipo, inicio: this.inicio, fin: this.fin};
  }

  readonly borrador = conservarBorrador({
    nombre: () => 'propuesta-ventana',
    leer: () => this.periodo(),
    restaurar: (previo) => { Object.assign(this, previo); },
    enCurso: () => this.saving(),
  });
  readonly borradorComentarios = conservarBorrador({
    nombre: () => 'comentarios-ventana',
    leer: () => conTexto(this.comments),
    restaurar: (previos) => { this.comments = previos; },
    enCurso: () => this.saving(),
  });

  constructor() {
    if (this.puedeProponer) this.borrador.recuperar();
    this.borradorComentarios.recuperar();
    this.load();
  }
  load() {
    this.consultaFallida.set(false);
    this.loading.set(true);
    this.http.get<Ventana[]>('/api/v1/ventanas-formulacion').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (rows) => {
        this.windows.set(rows);
        for (const w of rows) if (w.estado !== 'propuesta') delete this.comments[w.id];
        this.loading.set(false);
      },
      error: () => {
        this.consultaFallida.set(true);
        this.loading.set(false);
      },
    });
  }
  canLeave() { return !this.saving(); }

  modificado() {
    return this.tipo !== this.original.tipo || this.inicio !== this.original.inicio || this.fin !== this.original.fin;
  }

  descartar() {
    Object.assign(this, this.original);
    this.borrador.limpiar();
    this.validacion.set('');
    this.error.set('');
    this.notice.set('');
  }

  proponer() {
    if (!this.puedeProponer || this.saving() || this.loading() || this.consultaFallida()) return;
    this.notice.set('');
    this.error.set('');
    this.validacion.set('');
    if (![this.inicio, this.fin].every(x => Number.isInteger(x) && x >= 1 && x <= 9999)) {
      this.validacion.set('Indica años enteros entre 1 y 9999.');
      return;
    }
    if (this.fin < this.inicio) {
      this.validacion.set('El año final debe ser igual o posterior al inicial.');
      return;
    }
    const enviado = this.periodo();
    this.send('Enviando propuesta…', 'Propuesta registrada. Pendiente de autorización.', () =>
      this.http.post<Ventana>('/api/v1/ventanas-formulacion', {
        tipo: this.tipo,
        anioInicio: this.inicio,
        anioFin: this.fin,
      }), enviado,
    );
  }
  comentar(w: Ventana) {
    const comentario = this.comments[w.id]?.trim();
    if (!comentario || this.session.active()?.rol !== 'AdministradorInstitucional') return;
    this.send('Guardando comentario…', 'Comentario guardado.', () =>
      this.http.patch<Ventana>(`/api/v1/ventanas-formulacion/${w.id}/comentario`, { comentario }),
    );
  }
  autorizar(w: Ventana) {
    if (this.session.active()?.rol !== 'DirectorPlanificacion') return;
    this.send('Autorizando ventana…', 'Ventana autorizada.', () => this.http.post<Ventana>(`/api/v1/ventanas-formulacion/${w.id}/autorizar`, {}));
  }
  private send(progreso: string, mensaje: string, request: () => Observable<Ventana>, enviado?: typeof this.original) {
    if (this.loading() || this.saving() || this.consultaFallida()) return;
    this.progreso = progreso;
    this.error.set('');
    this.notice.set('');
    this.saving.set(true);
    request().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (row) => {
        if (!row?.id || !['propuesta', 'autorizada'].includes(row.estado)) {
          this.verificar();
          return;
        }
        this.windows.update((rows) =>
          rows.some((x) => x.id === row.id)
            ? rows.map((x) => (x.id === row.id ? row : x))
            : [row, ...rows],
        );
        if (enviado) {
          Object.assign(this.original, enviado);
          this.borrador.limpiar(enviado);
        }
        if (row.comentario && this.comments[row.id]?.trim() === row.comentario) {
          delete this.comments[row.id];
          if (!this.borradorComentarios.hayCambios()) this.borradorComentarios.limpiar();
        }
        this.notice.set(mensaje);
        this.saving.set(false);
      },
      error: (e: HttpErrorResponse) => {
        if (e.status === 0 || e.status === 408 || e.status >= 500 || e.status < 400) {
          this.verificar();
          return;
        }
        this.error.set(e.error?.title ?? 'No se pudo guardar la ventana.');
        this.saving.set(false);
      },
    });
  }

  private verificar() {
    this.saving.set(false);
    this.error.set('No pudimos confirmar el envío. Revisa la lista actualizada antes de repetir la operación.');
    this.load();
  }
}
