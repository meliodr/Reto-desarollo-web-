import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { Session } from '../auth/session';

interface Persona {
  emisor: string;
  sujeto: string;
  nombre: string;
  cargo: string;
  dependencia: string;
  centroCosto: string | null;
  nivel: number | null;
  encargado: boolean;
  activo: boolean;
}

@Component({
  selector: 'app-directorio',
  template: `
    <details #panel (toggle)="abierto.set(panel.open)">
      <summary>Directorio laboral</summary>
      <p>Datos de personal de solo lectura en el ámbito de tu cuenta.</p>
      @if (error()) {
        <p role="alert">No se pudo consultar el directorio. Cierra y vuelve a abrir esta sección.</p>
      } @else if (personas() === null) {
        <p role="status">Consultando el directorio…</p>
      } @else {
        <label class="field">Buscar por nombre, cargo, dependencia o centro de costo
          <input type="search" [value]="busqueda()" (input)="busqueda.set($event.target.value)" />
        </label>
        <ul aria-label="Resultados del directorio">
          @for (p of visibles(); track clave(p)) {
            <li>
              <strong>{{ p.nombre }}{{ p.activo ? '' : ' · Inactivo' }}</strong>
              <span>{{ p.cargo }} · {{ p.dependencia }}{{ p.encargado ? ' · Encargado' : '' }}</span>
              <small>Centro de costo {{ p.centroCosto ?? '—' }} · Nivel {{ p.nivel ?? '—' }}</small>
              @if (indices().get(clave(p)); as indice) {
                @let accion = cuentas()[+indice].rol ? 'Gestionar acceso' : 'Solicitar creación de perfil';
                <button type="button" class="button button-secondary" [attr.aria-label]="accion + ' de ' + p.nombre"
                  (click)="gestionar.emit(indice)">{{ accion }}</button>
              }
            </li>
          } @empty {
            <li>No hay personas que coincidan con la consulta.</li>
          }
        </ul>
      }
    </details>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    summary { min-height: 44px; padding-block: .65rem; cursor: pointer; font-weight: 600; }
    label { display: grid; gap: .5rem; max-width: 36rem; margin-block: 1rem .5rem; font-weight: 600; }
    input { min-width: 0; font-weight: 400; appearance: auto; }
    ul { padding: 0; overflow: auto; max-height: 22rem; }
    li { display: grid; gap: .25rem; padding: .7rem 0; overflow-wrap: anywhere; border-bottom: 1px solid var(--line); }
    .button { justify-self: start; max-width: 100%; margin-top: .35rem; }
    small, p { color: var(--muted); }
  `,
})
export class Directorio {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  readonly cuentas = input<{ emisor: string; sujeto: string; rol: string | null }[]>([]);
  readonly gestionar = output<string>();
  readonly indices = computed(() => new Map(this.cuentas().map((p, i) => [this.clave(p), String(i)])));
  clave(p: Pick<Persona, 'emisor' | 'sujeto'>) {
    return JSON.stringify([p.emisor, p.sujeto]);
  }
  readonly personas = signal<Persona[] | null>(null);
  readonly abierto = signal(false);
  readonly error = signal(false);
  readonly busqueda = signal('');
  readonly visibles = computed(() => {
    const filtro = this.busqueda().trim().toLocaleLowerCase();
    return (this.personas() ?? []).filter((p) =>
      [p.nombre, p.cargo, p.dependencia, p.centroCosto].join(' ').toLocaleLowerCase().includes(filtro),
    );
  });

  constructor() {
    effect((cleanup) => {
      this.personas.set(null);
      this.busqueda.set('');
      this.error.set(false);
      if (!this.abierto() || !this.session.canRead() || !this.session.active()) return;
      const sub = this.http.get<Persona[]>('/api/v1/organizacion/directorio').subscribe({
        next: (personas) => this.personas.set(personas),
        error: () => this.error.set(true),
      });
      cleanup(() => sub.unsubscribe());
    });
  }
}
