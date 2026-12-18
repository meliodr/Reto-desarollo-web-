import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../auth/session';
import { rolDescripciones, rolEtiqueta } from './roles';

@Component({
  imports: [RouterLink],
  styles: `
    .cabecera {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1.25rem;
    }
    .avatar {
      width: 4.5rem;
      height: 4.5rem;
      border-radius: 24px;
      display: grid;
      place-items: center;
      font-size: 1.75rem;
      font-weight: 700;
      color: #fff;
      background: var(--gradient);
      box-shadow: var(--glow);
      flex: none;
    }
    .cabecera h2 {
      font-size: 1.6rem;
    }
    .cabecera p {
      color: var(--muted);
    }
    ul.permisos {
      margin: 0;
      padding-left: 1.2rem;
      display: grid;
      gap: 0.4rem;
    }
    .modulos {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
  template: `
    <section class="vista" aria-labelledby="perfil-titulo">
      <header class="vista-encabezado">
        <div>
          <h1 id="perfil-titulo">Mi perfil</h1>
          <p>Tu cuenta institucional, tus accesos y lo que tu rol te permite hacer.</p>
        </div>
        <a class="button button-secondary" routerLink="/configuracion">Preferencias de lectura</a>
      </header>

      <div class="glass seccion">
        <div class="cabecera">
          <span class="avatar" aria-hidden="true">{{ iniciales() }}</span>
          <div>
            <h2>{{ session.fullName() || session.name() }}</h2>
            <p>
              Usuario <strong>{{ session.name() }}</strong>
              @if (session.email()) {
                · {{ session.email() }}
              }
            </p>
          </div>
        </div>
        @if (session.active(); as activa) {
          <dl class="datos">
            <div>
              <dt>Institución activa</dt>
              <dd>{{ activa.nombre }}</dd>
            </div>
            <div>
              <dt>Rol en esta institución</dt>
              <dd>{{ etiqueta(activa.rol) }}</dd>
            </div>
            @if (activa.responsabilidad) {
              <div><dt>Responsabilidad asignada</dt><dd>{{ activa.responsabilidad }}</dd></div>
            }
            @if (activa.soloLectura) {
              <div><dt>Alcance</dt><dd>Solo lectura</dd></div>
            }
            <div>
              <dt>Módulos habilitados</dt>
              <dd class="modulos">
                <span
                  class="chip"
                  [class.chip-ok]="activa.modulos.pei"
                  [class.chip-neutral]="!activa.modulos.pei"
                  >PEI {{ activa.modulos.pei ? 'habilitado' : 'deshabilitado' }}</span
                >
                <span
                  class="chip"
                  [class.chip-ok]="activa.modulos.poa"
                  [class.chip-neutral]="!activa.modulos.poa"
                  >POA {{ activa.modulos.poa ? 'habilitado' : 'deshabilitado' }}</span
                >
              </dd>
            </div>
          </dl>
        }
      </div>

      <div class="grid-dos">
        <section class="glass seccion" aria-labelledby="perfil-permisos">
          <div class="seccion-titulo"><h2 id="perfil-permisos">Qué puedes hacer</h2></div>
          <ul class="permisos">
            @for (p of permisos(); track p) {
              <li>{{ p }}</li>
            }
          </ul>
          <p class="kpi-nota">
            Los permisos los asigna la institución. Si necesitas otro acceso, solicítalo a tu
            administrador institucional.
          </p>
        </section>

        <section class="glass seccion" aria-labelledby="perfil-instituciones">
          <div class="seccion-titulo">
            <h2 id="perfil-instituciones">Mis instituciones</h2>
            <span>{{ session.institutions().length }}</span>
          </div>
          <ul class="lista-tarjetas">
            @for (i of session.institutions(); track i.id) {
              <li class="tarjeta-enlace">
                <strong>{{ i.nombre }}</strong>
                <span>{{ etiqueta(i.rol) }}</span>
                @if (i.id === session.active()?.id) {
                  <span class="chip chip-ok">Activa</span>
                }
              </li>
            }
          </ul>
          @if (session.institutions().length > 1) {
            <p class="kpi-nota">Cambia de institución con el selector «Institución activa».</p>
          }
        </section>
      </div>
    </section>
  `,
})
export class Perfil {
  readonly session = inject(Session);
  readonly etiqueta = rolEtiqueta;
  readonly iniciales = computed(() => {
    const base = (this.session.fullName() || this.session.name() || '?').replace(/^f0-/, '');
    const partes = base.split(/[\s._-]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '?') + (partes[1]?.[0] ?? '')).toUpperCase();
  });
  readonly permisos = computed(() => {
    const activa = this.session.active();
    if (activa?.soloLectura) {
      return ['Consulta la información disponible para tu rol y ámbito sin realizar cambios.'];
    }
    return rolDescripciones[activa?.rol ?? ''] ?? [];
  });
}
