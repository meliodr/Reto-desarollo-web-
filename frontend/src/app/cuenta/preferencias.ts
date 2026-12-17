import { Injectable, effect, signal } from '@angular/core';

export type TamanoLetra = 'normal' | 'grande' | 'muy-grande';

export interface Preferencias {
  letra: TamanoLetra;
  contraste: boolean;
  sinTransparencia: boolean;
  menosMovimiento: boolean;
}

const CLAVE = 'sisplan.preferencias';
const INICIAL: Preferencias = {
  letra: 'normal',
  contraste: false,
  sinTransparencia: false,
  menosMovimiento: false,
};

/** Preferencias de lectura guardadas en este navegador; no se envían al servidor. */
@Injectable({ providedIn: 'root' })
export class PreferenciasService {
  readonly valor = signal<Preferencias>(this.leer());

  constructor() {
    effect(() => this.aplicar(this.valor()));
  }

  cambiar(cambio: Partial<Preferencias>) {
    this.valor.update((actual) => ({ ...actual, ...cambio }));
    try {
      localStorage.setItem(CLAVE, JSON.stringify(this.valor()));
    } catch {
      // Sin almacenamiento, la preferencia dura hasta recargar.
    }
  }

  restablecer() {
    this.cambiar(INICIAL);
  }

  private leer(): Preferencias {
    try {
      const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? 'null');
      return { ...INICIAL, ...(guardado ?? {}) };
    } catch {
      return { ...INICIAL };
    }
  }

  private aplicar(p: Preferencias) {
    const raiz = document.documentElement;
    raiz.dataset['letra'] = p.letra;
    raiz.classList.toggle('alto-contraste', p.contraste);
    raiz.classList.toggle('sin-transparencia', p.sinTransparencia);
    raiz.classList.toggle('menos-movimiento', p.menosMovimiento);
  }
}
