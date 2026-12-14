import { Component, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { PendingChanges } from './app.routes';
import { Session } from './auth/session';
import { MisActividades } from './poa/mis-actividades';
import { Feedback } from './pei/feedback';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MisActividades],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly session = inject(Session);
  readonly feedback = inject(Feedback);
  readonly switchingInstitution = signal(false);
  private readonly router = inject(Router);
  private readonly outlet = viewChild(RouterOutlet);

  async logout() {
    const outlet = this.outlet();
    if (outlet?.isActivated && (outlet.component as Partial<PendingChanges>).canLeave?.() === false) return;
    await this.session.logout();
  }

  async switchInstitution(select: HTMLSelectElement) {
    const id = select.value;
    const previous = this.session.active()?.id;
    if (!id || previous === id || this.switchingInstitution()) return;
    const previousModule = this.router.url.split(/[/?#]/)[1];
    this.switchingInstitution.set(true);
    try {
      // Conserva la selección solicitada mientras la navegación consulta cambios pendientes.
      if (!(await this.router.navigateByUrl('/institucion')) && this.router.url !== '/institucion') {
        select.value = previous ?? '';
        return;
      }
      this.feedback.message.set('');
      await this.session.selectInstitution(id);
      if (this.session.active()?.id !== id) return;
      const target = previousModule === 'poas' && this.session.poa() ? '/poas' : this.session.home();
      await this.router.navigateByUrl(target, { replaceUrl: true });
    } finally {
      this.switchingInstitution.set(false);
    }
  }
}
