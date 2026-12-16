import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { EjeMapa, MapaEstrategico, PeiMapaApi } from './pei-mapa-api';

/** Vista de lectura del PEI en su orden natural: eje → objetivos → indicadores y metas. */
@Component({
  selector: 'app-pei-estructura',
  styles: `
    :host {
      display: block;
      margin-bottom: 1.5rem;
    }
    .resumen {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      gap: 0.75rem;
    }
    .resumen div {
      padding: 0.9rem 1.1rem;
      border-radius: 18px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid var(--glass-border);
    }
    .resumen strong {
      display: block;
      font-size: 2.2rem;
      line-height: 1.1;
      color: #fff;
    }
    .resumen span {
      color: var(--muted);
      font-weight: 600;
    }
    .ejes {
      display: grid;
      gap: 0.75rem;
    }
    details.eje {
      border: 1px solid var(--glass-border);
      border-radius: 22px;
      background: rgba(255, 255, 255, 0.035);
      overflow: hidden;
    }
    details.eje[open] {
      border-color: rgba(168, 121, 255, 0.5);
    }
    details.eje > summary {
      display: flex;
      align-items: center;
      gap: 0.9rem;
      padding: 1rem 1.25rem;
      list-style: none;
    }
    details.eje > summary::-webkit-details-marker {
      display: none;
    }
    details.eje > summary::after {
      content: '';
      margin-left: auto;
      width: 10px;
      height: 10px;
      border-right: 2px solid var(--muted);
      border-bottom: 2px solid var(--muted);
      transform: rotate(45deg);
      transition: transform 0.15s;
      flex: none;
    }
    details.eje[open] > summary::after {
      transform: rotate(225deg);
    }
    .num {
      display: grid;
      place-items: center;
      width: 2.6rem;
      height: 2.6rem;
      flex: none;
      border-radius: 14px;
      background: var(--gradient);
      color: #fff;
      font-weight: 800;
    }
    .eje-titulo {
      display: grid;
    }
    .eje-titulo strong {
      font-size: 1.15rem;
      color: #fff;
    }
    .eje-titulo span {
      color: var(--muted);
    }
    .objetivos {
      display: grid;
      gap: 0.9rem;
      padding: 0 1.25rem 1.25rem;
    }
    .objetivo {
      padding: 1rem 1.15rem;
      border-radius: 18px;
      background: rgba(10, 6, 20, 0.45);
      border: 1px solid var(--line);
      display: grid;
      gap: 0.6rem;
    }
    .objetivo h4 {
      margin: 0;
      font-size: 1.05rem;
      color: #fff;
    }
    .codigo {
      color: var(--pink);
      font-weight: 800;
      margin-right: 0.4rem;
    }
    .objetivo dl {
      margin: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
      gap: 0.5rem 1.25rem;
    }
    .objetivo dt {
      color: var(--muted);
      font-weight: 600;
      font-size: 0.9375rem;
    }
    .objetivo dd {
      margin: 0;
    }
    .tabla {
      overflow-x: auto;
      border-radius: 14px;
      border: 1px solid var(--line);
    }
    .tabla table {
      min-width: 36rem;
    }
    .tabla th,
    .tabla td {
      padding: 0.6rem 0.9rem;
    }
    .meta {
      font-weight: 700;
      color: #fff;
    }
  `,
  template: `
    <section class="panel seccion" aria-labelledby="estructura-titulo">
      <div class="seccion-titulo">
        <h2 id="estructura-titulo">Estructura estratégica</h2>
        <span>Ejes → objetivos → indicadores y metas</span>
      </div>
      @if (error()) {
        <p class="notice notice-error" role="alert">
          No se pudo consultar la estructura del plan.
          <button type="button" class="text-button" (click)="reintentar()">Reintentar</button>
        </p>
      } @else if (mapa(); as m) {
        <div class="resumen" aria-label="Resumen de la estructura">
          <div>
            <strong>{{ ejes().length }}</strong
            ><span>Ejes estratégicos</span>
          </div>
          <div>
            <strong>{{ totalObjetivos() }}</strong
            ><span>Objetivos</span>
          </div>
          <div>
            <strong>{{ totalIndicadores() }}</strong
            ><span>Indicadores con meta</span>
          </div>
        </div>
        @if (ejes().length) {
          <div class="ejes">
            @for (eje of ejes(); track eje.id; let i = $index) {
              <details class="eje" [open]="i === 0">
                <summary>
                  <span class="num" aria-hidden="true">{{ i + 1 }}</span>
                  <span class="eje-titulo"
                    ><strong>{{ eje.nombre }}</strong
                    ><span
                      >{{ activos(eje).length }}
                      {{ activos(eje).length === 1 ? 'objetivo' : 'objetivos' }} ·
                      {{ indicadoresDe(eje) }}
                      {{ indicadoresDe(eje) === 1 ? 'indicador' : 'indicadores' }}</span
                    ></span
                  >
                </summary>
                <div class="objetivos">
                  @if (eje.descripcion) {
                    <p class="kpi-nota">{{ eje.descripcion }}</p>
                  }
                  @for (o of activos(eje); track o.id) {
                    <article class="objetivo">
                      <h4>
                        <span class="codigo">{{ o.codigo }}</span
                        >{{ o.nombre }}
                      </h4>
                      <dl>
                        @if (o.descripcion) {
                          <div>
                            <dt>Descripción</dt>
                            <dd>{{ o.descripcion }}</dd>
                          </div>
                        }
                        @if (o.resultadoEsperado) {
                          <div>
                            <dt>Resultado esperado</dt>
                            <dd>{{ o.resultadoEsperado }}</dd>
                          </div>
                        }
                        @if (o.lineaAccion) {
                          <div>
                            <dt>Línea de acción</dt>
                            <dd>{{ o.lineaAccion }}</dd>
                          </div>
                        }
                      </dl>
                      @if (o.indicadores.length) {
                        <div
                          class="tabla"
                          role="region"
                          [attr.aria-label]="'Indicadores de ' + o.codigo"
                          tabindex="0"
                        >
                          <table>
                            <thead>
                              <tr>
                                <th scope="col">Indicador</th>
                                <th scope="col">Línea base</th>
                                <th scope="col">Meta</th>
                                <th scope="col">Frecuencia</th>
                              </tr>
                            </thead>
                            <tbody>
                              @for (ind of o.indicadores; track ind.id) {
                                <tr>
                                  <td>{{ ind.nombre }}</td>
                                  <td>{{ valor(ind.lineaBase, ind.unidad) }}</td>
                                  <td class="meta">{{ valor(ind.meta, ind.unidad) }}</td>
                                  <td>{{ ind.frecuencia || '—' }}</td>
                                </tr>
                              }
                            </tbody>
                          </table>
                        </div>
                      } @else {
                        <p class="kpi-nota">Este objetivo aún no tiene indicadores.</p>
                      }
                    </article>
                  } @empty {
                    <p class="vacio">Este eje aún no tiene objetivos.</p>
                  }
                </div>
              </details>
            }
          </div>
        } @else {
          <p class="vacio">El plan todavía no tiene ejes estratégicos.</p>
        }
      } @else {
        <p role="status">Consultando la estructura del plan…</p>
      }
    </section>
  `,
})
export class PeiEstructura {
  private readonly api = inject(PeiMapaApi);
  readonly peiId = input.required<string>();
  readonly refreshKey = input<string>('');
  readonly mapa = signal<MapaEstrategico | null>(null);
  readonly error = signal(false);
  private readonly intento = signal(0);

  readonly ejes = computed(() => (this.mapa()?.ejes ?? []).filter((e) => e.activo));
  readonly totalObjetivos = computed(() =>
    this.ejes().reduce((n, e) => n + this.activos(e).length, 0),
  );
  readonly totalIndicadores = computed(() =>
    this.ejes().reduce((n, e) => n + this.indicadoresDe(e), 0),
  );

  constructor() {
    effect((cleanup) => {
      const id = this.peiId();
      this.refreshKey();
      this.intento();
      this.error.set(false);
      const sub = this.api.consultar(id).subscribe({
        next: (m) => this.mapa.set(m),
        error: () => this.error.set(true),
      });
      cleanup(() => sub.unsubscribe());
    });
  }

  activos(eje: EjeMapa) {
    return eje.objetivos.filter((o) => o.activo);
  }
  indicadoresDe(eje: EjeMapa) {
    return this.activos(eje).reduce((n, o) => n + o.indicadores.length, 0);
  }
  valor(v: string | null, unidad: string | null) {
    if (v === null || v === '') return '—';
    return unidad === 'porcentaje' ? `${v} %` : unidad ? `${v} ${unidad}` : v;
  }
  reintentar() {
    this.intento.update((n) => n + 1);
  }
}
