import {
  Component, DestroyRef, Directive, ElementRef, Injectable, OnDestroy, OnInit,
  Signal, afterEveryRender, inject, input, output, signal, untracked,
} from '@angular/core';
import { MemoriaVista } from './memoria-vista';
import { Session } from './session';

interface Copia { valor: string; incierto: boolean; }

/**
 * Texto sin enviar, solo en memoria de esta pestaña. Se separa por institución, rol y dependencia,
 * y desaparece al enviar, descartar, cerrar sesión o cambiar de institución. Nunca guarda archivos.
 */
@Injectable({ providedIn: 'root' })
export class BorradoresMemoria {
  private readonly memoria = inject(MemoriaVista);
  private readonly session = inject(Session);
  private readonly abiertos = new Set<() => boolean>();
  private readonly guardados = new Set<string>();
  private generacion = 0;

  constructor() {
    this.session.contextChanged?.subscribe(() => {
      this.generacion++;
      this.abiertos.clear();
      this.guardados.clear();
    });
  }

  /** Identifica el ámbito. Un formulario abierto en otro ámbito no puede leer ni escribir en este. */
  ambito() {
    const activa = this.session.active();
    return activa && JSON.stringify([this.generacion, activa.id, activa.rol, activa.dependenciaId]);
  }

  hay() { return this.guardados.size > 0 || [...this.abiertos].some(pendiente => pendiente()); }

  vigilar(pendiente: () => boolean) {
    this.abiertos.add(pendiente);
    return () => { this.abiertos.delete(pendiente); };
  }

  leer(nombre: string) { return this.memoria.abrir<Copia>('borrador-' + nombre).leer(); }

  guardar(nombre: string, valor: string, incierto: boolean) {
    this.memoria.abrir<Copia>('borrador-' + nombre).guardar({ valor, incierto });
    this.guardados.add(nombre);
  }

  eliminar(nombre: string) {
    this.memoria.abrir<Copia>('borrador-' + nombre).eliminar();
    this.guardados.delete(nombre);
  }
}

export interface OpcionesBorrador<T> {
  nombre: () => string;
  leer: () => T;
  restaurar: (valor: T) => void;
  /** Si se abandona la vista durante el envío, la copia advierte que quedó sin confirmar. */
  enCurso?: () => boolean;
}

export class Borrador<T> {
  readonly recuperado = signal(false);
  readonly incierto = signal(false);
  private inicial = '';
  private ambito: string | null = null;
  private dejarDeVigilar = () => {};

  constructor(private readonly borradores: BorradoresMemoria, private readonly opciones: OpcionesBorrador<T>) {}

  private get vigente() { return !!this.ambito && this.ambito === this.borradores.ambito(); }
  private actual() { return JSON.stringify(this.opciones.leer()); }

  hayCambios() { return this.vigente && this.actual() !== this.inicial; }

  /** Se llama cuando ya están los datos que permiten comprobar la copia. Solo actúa la primera vez. */
  recuperar() { untracked(() => this.leerCopia()); }

  private leerCopia() {
    if (this.vigente) return;
    this.ambito = this.borradores.ambito();
    if (!this.vigente) return;
    this.inicial = this.actual();
    this.dejarDeVigilar();
    this.dejarDeVigilar = this.borradores.vigilar(() => this.hayCambios());
    const nombre = this.opciones.nombre();
    const copia = this.borradores.leer(nombre);
    if (!copia) return;
    this.opciones.restaurar(JSON.parse(copia.valor));
    this.borradores.eliminar(nombre);
    this.incierto.set(copia.incierto);
    this.recuperado.set(this.hayCambios());
  }

  /** Lo que hay ahora, o lo que se envió, deja de considerarse pendiente. */
  limpiar(enviado: T = this.opciones.leer()) {
    this.inicial = JSON.stringify(enviado);
    this.recuperado.set(false);
    this.incierto.set(false);
    if (this.vigente) this.borradores.eliminar(this.opciones.nombre());
  }

  /** Conserva la propuesta y permite volver a recuperarla. */
  guardar() { untracked(() => this.guardarCopia()); }

  private guardarCopia() {
    this.dejarDeVigilar();
    if (this.vigente) {
      const nombre = this.opciones.nombre();
      if (this.hayCambios()) this.borradores.guardar(nombre, this.actual(), this.opciones.enCurso?.() || this.incierto());
      else this.borradores.eliminar(nombre);
    }
    this.ambito = null;
    this.recuperado.set(false);
    this.incierto.set(false);
  }
}

/** Para formularios enlazados a propiedades. Usar en un contexto de inyección. */
export function conservarBorrador<T>(opciones: OpcionesBorrador<T>) {
  const borrador = new Borrador(inject(BorradoresMemoria), opciones);
  inject(DestroyRef).onDestroy(() => borrador.guardar());
  return borrador;
}

/** Quita las entradas vacías para que un campo borrado no cuente como cambio. */
export function conTexto(notas: Record<string, string | null | undefined>) {
  return Object.fromEntries(Object.entries(notas).filter(([, texto]) => texto?.trim())) as Record<string, string>;
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const esControl = (control: unknown): control is Control =>
  (control instanceof HTMLInputElement && !['file', 'hidden', 'password'].includes(control.type)) ||
  control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement;

/** Para formularios nativos: conserva los campos con nombre, excepto archivos. */
@Directive({
  selector: 'form[conservar]',
  exportAs: 'conservado',
  host: {
    'data-conservado': '',
    '(input)': 'editar($event.target)',
    '(change)': 'editar($event.target)',
    '(submit)': 'enviado = true',
    '(reset)': 'olvidar()',
  },
})
export class FormularioConservado implements OnInit, OnDestroy {
  readonly conservar = input.required<string>();
  readonly recuperado = signal(false);
  readonly incierto = signal(false);
  enviado = false;
  private readonly borradores = inject(BorradoresMemoria);
  private readonly form = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;
  private readonly valores = new Map<string, string>();
  private readonly porAplicar = new Map<string, string>();
  private readonly controles = new Map<string, Control>();
  private ambito: string | null = null;
  private dejarDeVigilar = () => {};

  constructor() {
    // Algunas opciones llegan después del formulario; cada campo se restaura cuando puede aceptar su valor.
    afterEveryRender({ write: () => {
      // Un campo provisional puede ser sustituido por un selector al llegar sus opciones.
      for (const [nombre, valor] of this.valores) if (!this.controles.get(nombre)?.isConnected) {
        this.valores.delete(nombre);
        this.porAplicar.set(nombre, valor);
      }
      if (this.porAplicar.size) this.aplicar();
    } });
  }

  private get vigente() { return !!this.ambito && this.ambito === this.borradores.ambito(); }

  ngOnInit() {
    this.ambito = this.borradores.ambito();
    if (!this.vigente) return;
    this.dejarDeVigilar = this.borradores.vigilar(() => this.pendiente());
    const copia = this.borradores.leer(this.conservar());
    if (!copia) return;
    for (const [nombre, valor] of JSON.parse(copia.valor) as [string, string][]) this.porAplicar.set(nombre, valor);
    this.borradores.eliminar(this.conservar());
    this.recuperado.set(true);
    this.incierto.set(copia.incierto);
  }

  ngOnDestroy() {
    this.dejarDeVigilar();
    if (!this.vigente) return;
    if (this.pendiente()) {
      this.borradores.guardar(this.conservar(), JSON.stringify([...this.porAplicar, ...this.valores]), this.enviado || this.incierto());
    } else this.borradores.eliminar(this.conservar());
  }

  editar(control: EventTarget | null) {
    if (!esControl(control) || !control.name) return;
    this.enviado = false;
    this.porAplicar.delete(control.name);
    this.anotar(control);
  }

  olvidar() {
    this.valores.clear();
    this.porAplicar.clear();
    this.enviado = false;
    this.recuperado.set(false);
    this.incierto.set(false);
    if (this.vigente) this.borradores.eliminar(this.conservar());
  }

  descartar() { this.form.reset(); }

  private pendiente() { return this.valores.size > 0 || this.porAplicar.size > 0; }

  private anotar(control: Control) {
    const original = control instanceof HTMLSelectElement
      ? ([...control.options].find(o => o.defaultSelected) ?? control.options[0])?.value ?? ''
      : control.defaultValue;
    if (control.value === original) this.valores.delete(control.name);
    else {
      this.valores.set(control.name, control.value);
      this.controles.set(control.name, control);
    }
  }

  private aplicar() {
    for (const [nombre, valor] of this.porAplicar) {
      const control = this.form.elements.namedItem(nombre);
      if (!esControl(control)) continue;
      const previo = control.value;
      control.value = valor;
      if (control.value !== valor) { control.value = previo; continue; }
      this.porAplicar.delete(nombre);
      this.anotar(control);
      // Los campos que dependen de una selección se ajustan igual que cuando la cambia la persona.
      if (control instanceof HTMLSelectElement) control.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}

@Component({
  selector: 'sisplan-borrador-recuperado',
  template: `
    @if (de().recuperado()) {
      <p role="status">
        Recuperamos lo que habías escrito aquí.
        {{ de().incierto()
          ? 'El envío anterior quedó sin confirmar. Comprueba si se registró antes de repetirlo.'
          : 'Aún no se ha enviado.' }}
      </p>
      <button type="button" class="button button-secondary" (click)="descartar.emit()">Descartar borrador</button>
    }`,
  styles: `
    :host { display: contents; }
    p { grid-column: 1 / -1; margin: 0; padding: .75rem 1rem; border: 1px solid var(--line); border-inline-start: 4px solid var(--blue); border-radius: var(--radius-control); background: var(--soft); color: var(--ink); }
    button { grid-column: 1 / -1; justify-self: start; align-self: start; }
  `,
})
export class BorradorRecuperado {
  readonly de = input.required<{ recuperado: Signal<boolean>; incierto: Signal<boolean> }>();
  readonly descartar = output<void>();
}
