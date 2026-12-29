import { DestroyRef, Injectable, inject } from '@angular/core';
import { Session } from './session';

/** Solo en esta pestaña. Nunca se serializan respuestas, adjuntos ni credenciales. */
@Injectable({ providedIn: 'root' })
export class MemoriaVista {
  private readonly session = inject(Session);
  private readonly valores = new Map<string, unknown>();
  private generacion = 0;

  constructor() {
    this.session.contextChanged?.subscribe(() => {
      this.generacion++;
      this.valores.clear();
    });
  }

  abrir<T>(nombre: string) {
    const contexto = this.session.active();
    const generacion = this.generacion;
    const clave = JSON.stringify([contexto?.id, contexto?.rol, contexto?.dependenciaId, nombre]);
    const vigente = () => contexto && contexto === this.session.active() && generacion === this.generacion;
    return {
      leer: () => vigente() ? this.valores.get(clave) as T | undefined : undefined,
      guardar: (valor: T) => { if (vigente()) this.valores.set(clave, valor); },
      eliminar: () => { if (vigente()) this.valores.delete(clave); },
    };
  }
}

/** Captura al salir, sin interferir con la edición ni con la petición inicial. */
export function recordar<T>(nombre: string, leer: () => T, restaurar: (valor: T) => void) {
  const memoria = inject(MemoriaVista).abrir<T>(nombre);
  const previo = memoria.leer();
  if (previo !== undefined) restaurar(previo);
  inject(DestroyRef).onDestroy(() => memoria.guardar(leer()));
}
