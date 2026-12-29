import { Operaciones } from './auth/operaciones';
import { MemoriaVista } from './auth/memoria-vista';
import { BorradoresMemoria } from './auth/borradores-memoria';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map, tap } from 'rxjs';
import { NavigationStart, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { PendingChanges } from './app.routes';
import { Session } from './auth/session';
import { MisActividades } from './poa/mis-actividades';
import { Feedback } from './pei/feedback';
import { BandejaService } from './cuenta/bandeja';
import { PreferenciasService } from './cuenta/preferencias';
import { rolEtiqueta } from './cuenta/roles';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MisActividades],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: { '(window:beforeunload)': 'avisarAlCerrar($event)' },
})
export class App {
  readonly operaciones = inject(Operaciones);
  readonly session = inject(Session);
  readonly feedback = inject(Feedback);
  readonly switchingInstitution = signal(false);
  private readonly borradores = inject(BorradoresMemoria);
  private readonly router = inject(Router);
  private readonly outlet = viewChild(RouterOutlet);
  readonly bandeja = inject(BandejaService);
  // Aplica las preferencias de lectura guardadas desde el primer render.
  private readonly preferencias = inject(PreferenciasService);
  readonly rol = rolEtiqueta;
  /** Menú desplegable en pantallas estrechas; se cierra al navegar. */
  readonly menuAbierto = signal(false);
  cerrarMenu(control: HTMLButtonElement) {
    this.menuAbierto.set(false);
    control.focus();
  }
  readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      tap(() => this.menuAbierto.set(false)),
      map(() => this.router.url.split(/[?#]/)[0]),
    ),
    { initialValue: this.router.url.split(/[?#]/)[0] },
  );
  /** Planes operativos se resalta en sus expedientes, pero no en el informe. */
  readonly enPoa = computed(
    () => this.url().startsWith('/poas') && !this.url().startsWith('/poas/informe'),
  );
  /** El Involucrado conserva su bandeja de actividades, pero también consulta su perfil. */
  readonly rutaPersonal = computed(() => ['/perfil', '/configuracion'].includes(this.url()));
  readonly iniciales = computed(() => {
    const base = (this.session.fullName() || this.session.name() || '?').replace(/^f0-/, '');
    const partes = base.split(/[\s._-]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '?') + (partes[1]?.[0] ?? '')).toUpperCase();
  });

  constructor() {
    const memoria = inject(MemoriaVista);
    const posicion = () => memoria.abrir<number>('posicion-' + this.router.url);
    let cancelar = () => {};
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) {
        cancelar();
        posicion().guardar(window.scrollY);
      }
      if (!(event instanceof NavigationEnd) || this.router.url.includes('#')) return;
      const y = posicion().leer();
      if (!y || typeof ResizeObserver === 'undefined') return;
      // Los listados recuperan su altura al terminar la consulta. Cede ante interacción manual.
      const controlador = new AbortController();
      const observer = new ResizeObserver(() => {
        if (document.documentElement.scrollHeight < y + window.innerHeight) return;
        window.scrollTo({top: y, behavior: 'instant'});
        cancelar();
      });
      cancelar = () => { observer.disconnect(); controlador.abort(); };
      for (const tipo of ['wheel', 'pointerdown', 'keydown', 'touchstart']) {
        window.addEventListener(tipo, cancelar, {once:true, signal: controlador.signal});
      }
      observer.observe(document.body);
    });
  }

  /** Una recarga o el cierre de la pestaña elimina las propuestas que solo están en memoria. */
  avisarAlCerrar(event: BeforeUnloadEvent) {
    if (!this.borradores.hay()) return;
    event.preventDefault();
    event.returnValue = true;
  }

  async logout() {
    const outlet = this.outlet();
    if (outlet?.isActivated && (outlet.component as Partial<PendingChanges>).canLeave?.() === false)
      return;
    if (this.borradores.hay() && !window.confirm('Hay textos sin enviar en esta pestaña. Si cierras la sesión se eliminarán. ¿Continuar?')) return;
    await this.session.logout();
  }

  async switchInstitution(select: HTMLSelectElement) {
    const id = select.value;
    const previous = this.session.active()?.id;
    if (!id || previous === id || this.switchingInstitution()) return;
    if (this.borradores.hay() && !window.confirm('Hay textos sin enviar en esta institución. Si cambias se eliminarán. ¿Continuar?')) {
      select.value = previous ?? '';
      return;
    }
    const previousModule = this.router.url.split(/[/?#]/)[1];
    this.switchingInstitution.set(true);
    try {
      // Conserva la selección solicitada mientras la navegación consulta cambios pendientes.
      if (
        !(await this.router.navigateByUrl('/institucion')) &&
        this.router.url !== '/institucion'
      ) {
        select.value = previous ?? '';
        return;
      }
      this.feedback.message.set('');
      await this.session.selectInstitution(id);
      if (this.session.active()?.id !== id) return;
      const target =
        previousModule === 'poas' && this.session.poa() ? '/poas' : this.session.home();
      await this.router.navigateByUrl(target, { replaceUrl: true });
    } finally {
      this.switchingInstitution.set(false);
    }
  }
}
