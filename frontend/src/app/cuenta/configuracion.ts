import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../auth/session';
import { PreferenciasService, TamanoLetra } from './preferencias';

@Component({
  imports: [RouterLink],
  styleUrl: './configuracion.css',
  template: `
    <section class="vista" aria-labelledby="config-titulo">
      <header class="vista-encabezado">
        <div>
          <h1 id="config-titulo">Configuración</h1>
          <p>
            Ajusta la lectura y la visualización de SISPLAN en este navegador.
          </p>
        </div>
      </header>

      <div class="config-layout">
        <section class="panel seccion preferencias" aria-labelledby="preferencias-titulo">
          <div class="preferencias-intro">
            <h2 id="preferencias-titulo">Preferencias de visualización</h2>
            <p>Los cambios se aplican al instante y se guardan en este navegador.</p>
          </div>
          <fieldset>
            <legend>Tamaño de la letra</legend>
            <div class="opciones">
              @for (o of tamanos; track o.valor) {
                <label class="opcion opcion-tamano">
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
          <fieldset class="preferencias-accesibilidad">
            <legend>Lectura y accesibilidad</legend>
            <div class="opciones">
              <label class="opcion opcion-accesibilidad">
                <input
                  type="checkbox"
                  [checked]="prefs.valor().contraste"
                  (change)="prefs.cambiar({ contraste: $any($event.target).checked })"
                />
                <span
                  ><strong>Alto contraste</strong
                  ><small>Aumenta el contraste de los textos secundarios y los bordes.</small></span
                >
              </label>
              <label class="opcion opcion-accesibilidad">
                <input
                  type="checkbox"
                  [checked]="prefs.valor().sinTransparencia"
                  (change)="prefs.cambiar({ sinTransparencia: $any($event.target).checked })"
                />
                <span
                  ><strong>Fondos sólidos</strong
                  ><small>Elimina la transparencia de los paneles.</small></span
                >
              </label>
              <label class="opcion opcion-accesibilidad">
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
          <div class="preferencias-acciones">
            <button type="button" class="button button-secondary" (click)="prefs.restablecer()">
              Restablecer preferencias
            </button>
          </div>
        </section>

        @if (session.active(); as activa) {
          <section class="panel seccion config-institucion" aria-labelledby="config-institucion">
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
      </div>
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
