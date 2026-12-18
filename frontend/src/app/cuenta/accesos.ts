import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Session } from '../auth/session';

interface Miembro {
  emisor: string;
  sujeto: string;
  rol: string;
  activa: boolean;
}
interface Solicitud {
  id: string;
  solicitanteEmisor: string;
  solicitanteSujeto: string;
  objetivoEmisor: string;
  objetivoSujeto: string;
  operacion: 'deshabilitar' | 'reactivar';
  estado: 'pendiente' | 'aprobada' | 'rechazada';
  motivo: string;
  observacion: string | null;
  creadaEn: string;
  decididaEn: string | null;
}

@Component({
  imports: [FormsModule],
  template: `
    <section class="vista" aria-labelledby="accesos-titulo">
      <header class="vista-encabezado">
        <div>
          <h1 id="accesos-titulo">Accesos institucionales</h1>
          <p>Las solicitudes no cambian el acceso hasta que las aprueba un Superadministrador.</p>
        </div>
      </header>
      @if (error()) { <p class="notice notice-error" role="alert">{{ error() }}</p> }
      @if (mensaje()) { <p class="notice notice-success" role="status">{{ mensaje() }}</p> }

      @if (esAdmin()) {
        <section class="glass seccion" aria-labelledby="solicitar-titulo">
          <h2 id="solicitar-titulo">Solicitar un cambio</h2>
          @if (miembros().length) {
            <form (submit)="$event.preventDefault(); solicitar()">
              <label for="cuenta">Cuenta de la institución</label>
              <select id="cuenta" name="cuenta" required [(ngModel)]="objetivo">
                <option value="">Selecciona una membresía existente</option>
                @for (miembro of miembros(); track miembro.emisor + ':' + miembro.sujeto) {
                  <option [value]="$index">
                    {{ miembro.rol }} · {{ miembro.sujeto }} · {{ miembro.emisor }} · {{ miembro.activa ? 'Habilitada' : 'Deshabilitada' }}
                  </option>
                }
              </select>
              @if (objetivo && miembros()[+objetivo]; as elegida) {
                <p>{{ elegida.sujeto }} · {{ elegida.emisor }} · {{ elegida.activa ? 'Deshabilitar' : 'Reactivar' }}</p>
              }
              <label for="motivo">Motivo</label>
              <textarea id="motivo" name="motivo" required maxlength="1000" rows="3"
                [(ngModel)]="motivo"></textarea>
              <button class="button button-primary" type="submit" [disabled]="guardando() || !objetivo || !motivo.trim()">
                Enviar a aprobación
              </button>
            </form>
          } @else {
            <p>No hay otras membresías institucionales que administrar.</p>
          }
        </section>
      }

      <section class="glass seccion" aria-labelledby="solicitudes-titulo">
        <h2 id="solicitudes-titulo">{{ esSuperadmin() ? 'Solicitudes para decidir' : 'Solicitudes enviadas' }}</h2>
        @if (cargando()) { <p role="status">Cargando solicitudes…</p> }
        @else if (!solicitudes().length) { <p>No hay solicitudes de acceso.</p> }
        @else {
          <ul class="lista-solicitudes">
            @for (item of solicitudes(); track item.id) {
              <li>
                <div>
                  <strong>{{ item.operacion === 'deshabilitar' ? 'Deshabilitar' : 'Reactivar' }} · {{ item.objetivoSujeto }}</strong>
                  <p>{{ item.motivo }}</p>
                  <small>Solicitó {{ item.solicitanteSujeto }} · {{ item.estado }}</small>
                  @if (item.observacion) { <p>Observación: {{ item.observacion }}</p> }
                </div>
                @if (esSuperadmin() && item.estado === 'pendiente') {
                  <div class="decision">
                    <label [for]="'obs-' + item.id">Observación de la decisión</label>
                    <input [id]="'obs-' + item.id" #obs maxlength="1000" />
                    <button class="button button-primary" type="button" [disabled]="guardando()"
                      (click)="decidir(item.id, true, obs.value)">Aprobar y aplicar</button>
                    <button class="button button-secondary" type="button" [disabled]="guardando()"
                      (click)="decidir(item.id, false, obs.value)">Rechazar</button>
                  </div>
                }
              </li>
            }
          </ul>
        }
      </section>
    </section>
  `,
  styles: `
    :host, .vista, .seccion, form, .decision { min-width: 0; overflow-wrap: anywhere; }
    form, .decision { display: grid; grid-template-columns: minmax(0, 1fr); gap: .7rem; max-width: 42rem; }
    select, textarea, input { min-width: 0; width: 100%; }
    form { margin-top: 1rem; }
    .lista-solicitudes { list-style: none; margin: 0; padding: 0; }
    .lista-solicitudes li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(15rem, .8fr); gap: 1rem; padding: 1rem 0; border-top: 1px solid var(--line, rgba(255,255,255,.14)); }
    .lista-solicitudes p { margin: .45rem 0; }
    @media (max-width: 700px) { .lista-solicitudes li { grid-template-columns: 1fr; } }
  `,
})
export class Accesos {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  readonly esAdmin = signal(this.session.active()?.rol === 'AdministradorInstitucional');
  readonly esSuperadmin = signal(this.session.active()?.rol === 'SuperAdministrador');
  readonly miembros = signal<Miembro[]>([]);
  readonly solicitudes = signal<Solicitud[]>([]);
  objetivo = '';
  motivo = '';
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly error = signal('');
  readonly mensaje = signal('');

  constructor() {
    if (this.esAdmin()) {
      this.http.get<Miembro[]>('/api/v1/administracion/accesos/miembros').subscribe({
        next: (items) => this.miembros.set(items), error: () => this.error.set('No se pudieron cargar las membresías de esta institución.'),
      });
    }
    this.cargarSolicitudes();
  }

  solicitar() {
    const miembro = this.miembros()[Number(this.objetivo)];
    if (!miembro || !this.motivo.trim()) return;
    this.guardando.set(true);
    this.error.set('');
    this.http.post('/api/v1/administracion/accesos/solicitudes', {
      objetivoEmisor: miembro.emisor,
      objetivoSujeto: miembro.sujeto,
      operacion: miembro.activa ? 'deshabilitar' : 'reactivar',
      motivo: this.motivo.trim(),
    }).subscribe({
      next: () => { this.mensaje.set('Solicitud enviada para aprobación.'); this.cargarSolicitudes(); this.guardando.set(false); },
      error: () => { this.error.set('No se pudo enviar la solicitud. Verifica el estado de la cuenta y vuelve a cargar.'); this.guardando.set(false); },
    });
  }

  decidir(id: string, aprobar: boolean, observacion: string) {
    this.guardando.set(true);
    this.error.set('');
    this.http.post(`/api/v1/administracion/accesos/solicitudes/${id}/decision`, { aprobar, observacion }).subscribe({
      next: () => { this.mensaje.set(aprobar ? 'Solicitud aprobada y cambio aplicado.' : 'Solicitud rechazada.'); this.cargarSolicitudes(); this.guardando.set(false); },
      error: () => { this.error.set('No se pudo resolver la solicitud; puede haber cambiado de estado.'); this.guardando.set(false); },
    });
  }

  private cargarSolicitudes() {
    this.cargando.set(true);
    this.http.get<Solicitud[]>('/api/v1/administracion/accesos/solicitudes').subscribe({
      next: (items) => { this.solicitudes.set(items); this.cargando.set(false); },
      error: () => { this.error.set('No se pudieron cargar las solicitudes de acceso.'); this.cargando.set(false); },
    });
  }
}
