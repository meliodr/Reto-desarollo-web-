import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BorradorRecuperado, conTexto, conservarBorrador } from '../auth/borradores-memoria';

interface Conformidad {
  objeto: 'propuesta' | 'cambio';
  id: string;
  fecha: string;
  anio: number;
  area: string;
  producto: string;
  actividades: string;
  tipo: 'agregar' | 'sustituir' | 'retirar';
  persona: string | null;
  saliente: string | null;
  responsabilidad: string | null;
  justificacion: string | null;
}

// RF-020: el Director de la unidad de procedencia no ve el POA ajeno; registra su conformidad en el mismo expediente.
@Component({
  imports: [RouterLink, FormsModule, BorradorRecuperado],
  template: `
    <a class="back-link" routerLink="/institucion">← Bandeja</a>
    <header class="page-heading"><div>
    <h1>Conformidad de participación</h1>
    <p>Personas de tu unidad propuestas para productos de otras áreas. La asignación no se aplica sin tu conformidad.</p>
    </div></header>
    @if (error()) { <p class="notice notice-error" role="alert">{{ error() }}</p> }
    @if (mensaje()) { <p class="notice notice-success" role="status">{{ mensaje() }}</p> }
    @if (cargando()) { <p role="status">Consultando expedientes…</p> }
    @else if (consultaFallida()) {
      <p class="notice notice-error" role="alert">No se pudieron consultar los expedientes.
        <button type="button" class="text-button" (click)="cargar()">Reintentar</button></p>
    }
    @else if (items().length === 0) { <p>No hay expedientes pendientes de tu conformidad.</p> }
    @if (items().length) { <sisplan-borrador-recuperado [de]="borrador" (descartar)="motivos = {}; borrador.limpiar()" /> }
    @for (x of items(); track x.id) {
      <section class="panel seccion">
        <h2>{{ x.objeto === 'propuesta' ? 'Propuesta inicial' : 'Cambio de participantes' }} · POA {{ x.anio }} · {{ x.area }}</h2>
        <p>Producto: {{ x.producto }} · Actividades: {{ x.actividades }}</p>
        @if (x.persona) { <p>Persona: {{ x.persona }} · {{ x.responsabilidad }}</p> }
        @if (x.saliente) { <p>Sustituye a: {{ x.saliente }}</p> }
        @if (x.justificacion) { <p>Justificación: {{ x.justificacion }}</p> }
        <div class="field"><label [for]="'motivo-' + x.id">Motivo (obligatorio para denegar)</label>
          <input [id]="'motivo-' + x.id" maxlength="1000" [ngModel]="motivos[x.id]" (ngModelChange)="motivos[x.id] = $event" /></div>
        <div class="acciones">
        <button type="button" class="button button-primary" [disabled]="ocupado()" (click)="decidir(x, true, motivos[x.id] ?? '')">Dar conformidad</button>
        <button type="button" class="button button-secondary" [disabled]="ocupado() || !motivos[x.id]?.trim()" (click)="decidir(x, false, motivos[x.id] ?? '')">Denegar</button>
        </div>
      </section>
    }`,
  styles: `
    :host { display: block; min-width: 0; }
    .panel { margin-block-start: 1rem; overflow-wrap: anywhere; }
    .field { margin: 0; }
    .acciones { display: flex; flex-wrap: wrap; gap: .75rem; }
  `,
})
export class ConformidadesParticipacion {
  private readonly http = inject(HttpClient);
  readonly items = signal<Conformidad[]>([]);
  readonly cargando = signal(true);
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly mensaje = signal('');

  readonly consultaFallida = signal(false);
  motivos: Record<string, string> = {};
  readonly borrador = conservarBorrador({
    nombre: () => 'conformidad',
    enCurso: () => this.ocupado(),
    leer: () => conTexto(this.motivos),
    restaurar: (previos) => { this.motivos = previos; },
  });

  constructor() { this.cargar(); }

  cargar() {
    this.cargando.set(true);
    this.consultaFallida.set(false);
    this.http.get<Conformidad[]>('/api/v1/conformidades-participacion').subscribe({
      next: (items) => {
        this.items.set(items);
        this.cargando.set(false);
        this.borrador.recuperar();
        this.motivos = Object.fromEntries(Object.entries(this.motivos).filter(([id]) => items.some((x) => x.id === id)));
        if (!this.borrador.hayCambios()) this.borrador.limpiar();
      },
      error: () => { this.items.set([]); this.cargando.set(false); this.consultaFallida.set(true); },
    });
  }

  decidir(x: Conformidad, conforme: boolean, motivo: string) {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.mensaje.set('');
    this.http.post(`/api/v1/conformidades-participacion/${x.objeto}/${x.id}`, { conforme, motivo: motivo.trim() || null }).subscribe({
      next: () => {
        this.ocupado.set(false);
        delete this.motivos[x.id];
        this.mensaje.set(conforme ? 'Conformidad registrada.' : 'Conformidad denegada.');
        this.cargar();
      },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        const campos = e.error?.errors as Record<string, string[]> | undefined;
        this.error.set(Object.values(campos ?? {})[0]?.[0] ?? e.error?.title ?? 'No se pudo registrar la decisión.');
      },
    });
  }
}
