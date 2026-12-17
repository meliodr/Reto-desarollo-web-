import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Session } from '../auth/session';

export interface Aviso {
  id: string;
  accion: string;
  detalle: string;
  fecha: string;
  ruta: string;
}

/** Avisos de la cuenta en la institución activa, compartidos por la barra lateral y la bandeja. */
@Injectable({ providedIn: 'root' })
export class BandejaService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly revision = signal(0);
  readonly avisos = signal<Aviso[] | null>(null);
  readonly error = signal(false);
  /** Avisos que piden una acción; los de consulta son informativos. */
  readonly pendientes = computed(() => (this.avisos() ?? []).filter((a) => esPendiente(a)).length);

  constructor() {
    effect((cleanup) => {
      const activa = this.session.active();
      this.revision();
      this.avisos.set(null);
      this.error.set(false);
      if (!activa || activa.rol === 'Involucrado') return;
      const sub = this.http.get<Aviso[]>('/api/v1/bandeja').subscribe({
        next: (rows) => this.avisos.set(rows),
        error: () => this.error.set(true),
      });
      cleanup(() => sub.unsubscribe());
    });
  }

  recargar() {
    this.revision.update((v) => v + 1);
  }
}

export function esPendiente(aviso: Aviso) {
  return !aviso.accion.startsWith('Consultar');
}
