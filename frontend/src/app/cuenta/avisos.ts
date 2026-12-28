import { recordar } from '../auth/memoria-vista';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Aviso, BandejaService, esPendiente } from './bandeja';

@Component({
  imports: [RouterLink],
  styles: `
    .grupos {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
      gap: 1.25rem;
      align-items: start;
    }
    .aviso {
      grid-template-columns: auto minmax(0, 1fr);
      column-gap: 0.9rem;
      align-items: start;
    }
    .aviso time {
      grid-row: span 2;
      min-width: 4.5rem;
      text-align: center;
      padding: 0.35rem 0.5rem;
      border-radius: 14px;
      background: var(--soft);
      color: var(--ink);
      font-weight: 700;
      line-height: 1.2;
    }
    .aviso time small {
      display: block;
      color: var(--muted);
      font-weight: 600;
    }
  `,
  template: `
    <section class="vista" aria-labelledby="avisos-titulo">
      <header class="vista-encabezado">
        <div>
          <h1 id="avisos-titulo">Avisos y tareas</h1>
          <p>Todo lo que requiere tu intervención en la institución activa, de todos los años.</p>
        </div>
        <button type="button" class="button button-secondary" (click)="bandeja.recargar()">
          Actualizar
        </button>
      </header>

      @if (bandeja.error()) {
        <p class="notice notice-error" role="alert">
          No se pudo consultar la bandeja. Pulsa «Actualizar» para reintentar.
        </p>
      } @else if (bandeja.avisos(); as avisos) {
        <div class="kpi-grid">
          <div class="glass kpi kpi-destacado">
            <span class="kpi-etiqueta">Por hacer</span>
            <span class="kpi-valor">{{ porHacer().length }}</span>
            <span class="kpi-nota">Avisos que piden una acción tuya</span>
          </div>
          <div class="glass kpi">
            <span class="kpi-etiqueta">Para tu información</span>
            <span class="kpi-valor">{{ informativos().length }}</span>
            <span class="kpi-nota">Resultados de solicitudes y decisiones</span>
          </div>
          <div class="glass kpi">
            <span class="kpi-etiqueta">Tipos de aviso</span>
            <span class="kpi-valor">{{ tipos().length }}</span>
            <span class="kpi-nota">Usa el filtro para ver uno solo</span>
          </div>
        </div>

        <div class="glass seccion">
          <div class="filtros" role="search">
            <label
              >Buscar
              <input
                type="search"
                placeholder="Producto, plan, motivo…"
                [value]="texto()"
                (input)="texto.set($any($event.target).value)"
            /></label>
            <label
              >Tipo de aviso
              <select (change)="tipo.set($any($event.target).value)">
                <option value="" [selected]="!tipo()">Todos los tipos</option>
                @for (t of tipos(); track t) {
                  <option [value]="t" [selected]="t === tipo()">{{ t }}</option>
                }
              </select></label
            >
            <span class="kpi-nota" role="status"
              >{{ filtrados().length }} de {{ avisos.length }} avisos</span
            >
          </div>
        </div>

        <div class="grupos">
          @for (grupo of grupos(); track grupo.titulo) {
            <section class="glass seccion" [attr.aria-labelledby]="grupo.id">
              <div class="seccion-titulo">
                <h2 [id]="grupo.id">{{ grupo.titulo }}</h2>
                <span>{{ grupo.items.length }}</span>
              </div>
              <ul class="lista-tarjetas">
                @for (a of grupo.items; track a.ruta + a.id + a.accion) {
                  <li>
                    <a class="tarjeta-enlace aviso" [routerLink]="a.ruta">
                      <time [attr.datetime]="a.fecha"
                        >{{ dia(a.fecha) }}<small>{{ mes(a.fecha) }}</small></time
                      >
                      <strong>{{ a.accion }}</strong>
                      <span>{{ a.detalle }}</span>
                    </a>
                  </li>
                } @empty {
                  <li class="vacio">{{ grupo.vacio }}</li>
                }
              </ul>
            </section>
          }
        </div>
      } @else {
        <p role="status">Consultando avisos…</p>
      }
    </section>
  `,
})
export class Avisos {
  readonly bandeja = inject(BandejaService);
  readonly texto = signal('');
  readonly tipo = signal('');
  constructor() {
    recordar('avisos', () => ({
      texto: this.texto(),
      tipo: this.tipo()
    }), previo => {
      this.texto.set(previo.texto);
      this.tipo.set(previo.tipo);
    });
  }
  readonly tipos = computed(() =>
    [...new Set((this.bandeja.avisos() ?? []).map((a) => a.accion))].sort((a, b) =>
      a.localeCompare(b, 'es'),
    ),
  );
  readonly filtrados = computed(() => {
    const q = this.texto().trim().toLocaleLowerCase('es');
    return (this.bandeja.avisos() ?? []).filter(
      (a) =>
        (!this.tipo() || a.accion === this.tipo()) &&
        (!q || `${a.accion} ${a.detalle}`.toLocaleLowerCase('es').includes(q)),
    );
  });
  readonly porHacer = computed(() => (this.bandeja.avisos() ?? []).filter(esPendiente));
  readonly informativos = computed(() =>
    (this.bandeja.avisos() ?? []).filter((a) => !esPendiente(a)),
  );
  readonly grupos = computed(() => {
    const items = this.filtrados();
    return [
      {
        id: 'avisos-pendientes',
        titulo: 'Por hacer',
        vacio: 'No tienes acciones pendientes con estos filtros.',
        items: items.filter(esPendiente),
      },
      {
        id: 'avisos-informativos',
        titulo: 'Para tu información',
        vacio: 'No hay avisos informativos con estos filtros.',
        items: items.filter((a: Aviso) => !esPendiente(a)),
      },
    ];
  });

  dia(fecha: string) {
    return fecha.slice(8, 10);
  }
  mes(fecha: string) {
    const meses = [
      'ene',
      'feb',
      'mar',
      'abr',
      'may',
      'jun',
      'jul',
      'ago',
      'sep',
      'oct',
      'nov',
      'dic',
    ];
    return `${meses[Number(fecha.slice(5, 7)) - 1] ?? ''} ${fecha.slice(0, 4)}`;
  }
}
