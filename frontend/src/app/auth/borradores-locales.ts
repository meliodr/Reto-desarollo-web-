import { Injectable, inject, signal } from '@angular/core';
import { Session } from './session';

export interface PropuestaLocal<T> { version: 1; valor: T; base: string; incierto: boolean; }

// RF-059: guardar y recuperar propuestas nunca realiza peticiones ni confirma operaciones.
// Cada manejador conserva el ámbito que lo creó y deja de operar al cambiar de identidad o rol.
export class BorradorLocal<T> {
  readonly mensaje = signal('');
  constructor(private readonly clave: string | null, private readonly actual: () => string | null) {}

  leer(validar: (valor: unknown) => valor is T): PropuestaLocal<T> | null {
    if (!this.clave || this.clave !== this.actual()) return null;
    try {
      const raw = sessionStorage.getItem(this.clave);
      if (!raw) return null;
      const propuesta = JSON.parse(raw);
      if (propuesta?.version !== 1 || typeof propuesta.base !== 'string' || typeof propuesta.incierto !== 'boolean' || !validar(propuesta.valor))
        throw new Error('Formato local no válido');
      this.mensaje.set(propuesta.incierto
        ? 'Propuesta recuperada sin confirmación del servidor. Comprueba el expediente antes de volver a enviarla.'
        : 'Propuesta recuperada en esta pestaña. Aún no se ha enviado.');
      return propuesta;
    } catch { this.mensaje.set('No se pudo recuperar la propuesta local.'); return null; }
  }

  guardar(valor: T, base = '', incierto = false) {
    if (!this.clave || this.clave !== this.actual()) return false;
    try {
      sessionStorage.setItem(this.clave, JSON.stringify({ version: 1, valor, base, incierto } satisfies PropuestaLocal<T>));
      this.mensaje.set(incierto
        ? 'Envío sin confirmar. La propuesta local se conserva; comprueba el expediente antes de reintentar.'
        : 'Cambios locales pendientes de envío en esta pestaña.');
      return true;
    } catch { this.mensaje.set('No se pudo conservar la propuesta en esta pestaña. Mantén el formulario abierto.'); return false; }
  }

  eliminar() {
    if (!this.clave || this.clave !== this.actual()) return false;
    try { sessionStorage.removeItem(this.clave); this.mensaje.set(''); return true; }
    catch { this.mensaje.set('No se pudo eliminar la copia local.'); return false; }
  }
}

@Injectable({ providedIn: 'root' })
export class BorradoresLocales {
  private readonly session = inject(Session);
  abrir<T>(formulario: string, recurso: string) {
    const actual = () => {
      const scope = this.session.draftScope(), activa = this.session.active();
      return scope && activa ? JSON.stringify(['sisplan.borrador.v1', ...scope, activa.rol, activa.dependenciaId, formulario, recurso]) : null;
    };
    return new BorradorLocal<T>(actual(), actual);
  }
}
