import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../auth/session';
import { PreferenciasService, TamanoLetra } from './preferencias';

@Component({
  imports: [RouterLink],
  styles: `
    fieldset {
      border: 0;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.75rem;
    }
    legend {
      font-size: 1.25rem;
      font-weight: 600;
      color: #fff;
      margin-bottom: 0.25rem;
    }
    .opciones {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
      gap: 0.75rem;
    }
    .opcion {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      cursor: pointer;
    }
    .opcion:has(input:checked) {
      border-color: var(--purple);
      background: rgba(168, 121, 255, 0.14);
    }
    .opcion input {
      width: 1.25rem;
      height: 1.25rem;
      flex: none;
    }
    .opcion span {
      display: grid;
    }
    .opcion small {
      color: var(--muted);
    }
    .muestra-1 {
      font-size: 1rem;
    }
    .muestra-2 {
      font-size: 1.12rem;
    }
    .muestra-3 {
      font-size: 1.24rem;
    }
  `,
  template: `
    <section class="vista" aria-labelledby="config-titulo">
      <header class="vista-encabezado">
        <div>
          <h1 id="config-titulo">Configuración</h1>
          <p>
            Ajusta cómo se ve SISPLAN en este navegador. Los cambios se aplican al instante y no
            afectan a otras personas.
          </p>
        </div>
        <button type="button" class="button button-secondary" (click)="prefs.restablecer()">
          Restablecer
        </button>
      </header>

      <div class="glass seccion">
        <fieldset>
          <legend>Tamaño de la letra</legend>
          <div class="opciones">
            @for (o of tamanos; track o.valor) {
              <label class="tarjeta-enlace opcion">
                <input
                  type="radio"
                  name="letra"
                  [value]="o.valor"
                  [checked]="prefs.valor().letra === o.valor"
                  (change)="prefs.cambiar({ letra: o.valor })"
                />
                <span
                  ><strong [class]="o.clase">{{ o.nombre }}</strong
                  ><small>{{ o.nota }}</small></span
                >
              </label>
            }
          </div>
        </fieldset>
      </div>

      <div class="glass seccion">
        <fieldset>
          <legend>Lectura y accesibilidad</legend>
          <div class="opciones">
            <label class="tarjeta-enlace opcion">
              <input
                type="checkbox"
                [checked]="prefs.valor().contraste"
                (change)="prefs.cambiar({ contraste: $any($event.target).checked })"
              />
              <span
                ><strong>Alto contraste</strong
                ><small>Textos secundarios y bordes más claros.</small></span
              >
            </label>
            <label class="tarjeta-enlace opcion">
              <input
                type="checkbox"
                [checked]="prefs.valor().sinTransparencia"
                (change)="prefs.cambiar({ sinTransparencia: $any($event.target).checked })"
              />
              <span
                ><strong>Fondos sólidos</strong
                ><small>Quita el efecto vidrio; útil en equipos lentos.</small></span
              >
            </label>
            <label class="tarjeta-enlace opcion">
              <input
                type="checkbox"
                [checked]="prefs.valor().menosMovimiento"
                (change)="prefs.cambiar({ menosMovimiento: $any($event.target).checked })"
              />
              <span
                ><strong>Reducir movimiento</strong
                ><small>Desactiva animaciones y transiciones.</small></span
              >
            </label>
          </div>
        </fieldset>
      </div>

      @if (session.active(); as activa) {
        <section class="glass seccion" aria-labelledby="config-institucion">
          <div class="seccion-titulo">
            <h2 id="config-institucion">Institución activa</h2>
            <span>Solo lectura</span>
          </div>
          <dl class="datos">
            <div>
              <dt>Institución</dt>
              <dd>{{ activa.nombre }}</dd>
            </div>
            <div>
              <dt>Módulo PEI</dt>
              <dd>{{ activa.modulos.pei ? 'Habilitado' : 'Deshabilitado' }}</dd>
            </div>
            <div>
              <dt>Módulo POA</dt>
              <dd>{{ activa.modulos.poa ? 'Habilitado' : 'Deshabilitado' }}</dd>
            </div>
          </dl>
          <p class="kpi-nota">
            La habilitación de módulos la gestiona la administración institucional.
            @if (activa.rol !== 'Involucrado') {
              Las fechas de entrega y solicitudes están en el
              <a routerLink="/calendario">calendario institucional</a>.
            }
          </p>
        </section>
      }
    </section>
  `,
})
export class Configuracion {
  readonly prefs = inject(PreferenciasService);
  readonly session = inject(Session);
  readonly tamanos: { valor: TamanoLetra; nombre: string; nota: string; clase: string }[] = [
    { valor: 'normal', nombre: 'Normal', nota: 'Recomendado (17 px)', clase: 'muestra-1' },
    { valor: 'grande', nombre: 'Grande', nota: '19 px', clase: 'muestra-2' },
    { valor: 'muy-grande', nombre: 'Muy grande', nota: '21 px', clase: 'muestra-3' },
  ];
}
