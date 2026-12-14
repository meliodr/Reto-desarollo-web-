import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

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
  imports: [RouterLink],
  template: `
    <a class="back-link" routerLink="/institucion">← Bandeja</a>
    <h1>Conformidad de participación</h1>
    <p>Personas de tu unidad propuestas para productos de otras áreas. La asignación no se aplica sin tu conformidad.</p>
    @if (error()) { <p role="alert">{{ error() }}</p> }
    @if (mensaje()) { <p role="status">{{ mensaje() }}</p> }
    @if (cargando()) { <p role="status">Consultando expedientes…</p> }
    @else if (items().length === 0) { <p>No hay expedientes pendientes de tu conformidad.</p> }
    @for (x of items(); track x.id) {
      <section class="panel">
        <h2>{{ x.objeto === 'propuesta' ? 'Propuesta inicial' : 'Cambio de participantes' }} · POA {{ x.anio }} · {{ x.area }}</h2>
        <p>Producto: {{ x.producto }} · Actividades: {{ x.actividades }}</p>
        @if (x.persona) { <p>Persona: {{ x.persona }} · {{ x.responsabilidad }}</p> }
        @if (x.saliente) { <p>Sustituye a: {{ x.saliente }}</p> }
        @if (x.justificacion) { <p>Justificación: {{ x.justificacion }}</p> }
        <label>Motivo (obligatorio para denegar) <input #motivo maxlength="1000" /></label>
        <button type="button" class="button button-primary" [disabled]="ocupado()" (click)="decidir(x, true, motivo.value)">Dar conformidad</button>
        <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="decidir(x, false, motivo.value)">Denegar</button>
      </section>
    }`,
})
export class ConformidadesParticipacion {
  private readonly http = inject(HttpClient);
  readonly items = signal<Conformidad[]>([]);
  readonly cargando = signal(true);
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly mensaje = signal('');

  constructor() { this.cargar(); }

  cargar() {
    this.cargando.set(true);
    this.http.get<Conformidad[]>('/api/v1/conformidades-participacion').subscribe({
      next: (items) => { this.items.set(items); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.error.set(e.error?.title ?? 'No se pudo consultar los expedientes.'); },
    });
  }

  decidir(x: Conformidad, conforme: boolean, motivo: string) {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.http.post(`/api/v1/conformidades-participacion/${x.objeto}/${x.id}`, { conforme, motivo: motivo.trim() || null }).subscribe({
      next: () => {
        this.ocupado.set(false);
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
