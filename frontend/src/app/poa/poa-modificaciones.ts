import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, takeUntil } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { BorradorLocal, BorradoresLocales } from '../auth/borradores-locales';
import { Session } from '../auth/session';

export interface PersonaRef { emisor: string; sujeto: string }

export interface ActividadOficial {
  id: string;
  productoId: string;
  nombre: string;
  meta: string;
  unidad: string;
  inicio: string;
  fin: string;
  responsable: PersonaRef;
  meses: (string | null)[];
  regla: string;
  excluida?: boolean;
}

export interface ActividadPropuesta {
  id: string;
  nombre: string;
  meta: string;
  unidad: string;
  responsable: PersonaRef;
  inicio: string;
  fin: string;
  meses: (string | null)[];
  regla: string;
  nueva?: boolean;
}

export interface Modificacion {
  id: string;
  productoId: string;
  producto: string;
  versionBase: { id: string; numero: number };
  ventana: string;
  actividades: ActividadPropuesta[];
  justificacion: string;
  estado: 'presentada' | 'observada' | 'remitida' | 'aplicada' | 'rechazada' | 'retirada';
  solicitante: PersonaRef;
  propia: boolean;
  presentadaEn: string;
  actualizadaEn: string;
  decisiones: { estado: string; motivo: string | null; fecha: string; sujeto: string }[];
  versionResultante: { id: string; numero: number } | null;
}

interface Borrador extends ActividadPropuesta { excluir: boolean; responsableKey: string }
interface PropuestaLocal { ventana: string; justificacion: string; actividades: Borrador[]; solicitudId: string | null; actualizadaEn: string | null; }

const estados: Record<Modificacion['estado'], string> = {
  presentada: 'En revisión de Área', observada: 'Observada', remitida: 'En Planificación',
  aplicada: 'Aplicada', rechazada: 'Rechazada', retirada: 'Retirada',
};
const pendientes = ['presentada', 'observada', 'remitida'];

// RF-029/RF-030: solicitud de modificación ordinaria de un producto aprobado. Solo cambia la planificación al aplicarse.
@Component({
  selector: 'sisplan-modificaciones',
  imports: [FormsModule],
  template: `
    <details [attr.aria-label]="'Modificaciones de ' + producto()">
      <summary>Modificaciones de la planificación · {{ propias().length }} solicitud(es)</summary>
      @for (m of propias(); track m.id) {
        <article class="detail-item">
          <h5>{{ estados[m.estado] }} · ventana {{ m.ventana }} · sobre la versión {{ m.versionBase.numero }}
            @if (m.versionResultante) { → versión {{ m.versionResultante.numero }} }</h5>
          <p>Justificación: {{ m.justificacion }}</p>
          <ul>
            @for (a of m.actividades; track a.id) {
              <li>{{ a.nueva ? 'Nueva: ' : '' }}{{ a.nombre }} · meta {{ a.meta }} {{ a.unidad }} · {{ resumen(a.meses) }}</li>
            }
            @for (nombre of excluidas(m); track nombre) { <li>Excluye: {{ nombre }}</li> }
          </ul>
          @for (d of m.decisiones; track $index) {
            <p>{{ etiquetaEstado(d.estado) }} · {{ d.fecha.slice(0, 10) }}@if (d.motivo) { · {{ d.motivo }} }</p>
          }
          @if (esPendiente(m)) {
            @if (puedeDecidir(m)) {
              <input #motivo maxlength="1000" [attr.aria-label]="'Motivo de la decisión sobre la modificación de ' + producto()"
                placeholder="Motivo (obligatorio para observar o rechazar)" />
              @for (accion of acciones(m); track accion) {
                <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="decidir(m, accion, motivo.value)">{{ etiquetas[accion] }}</button>
              }
            }
            @if (m.propia && puedeSolicitar() && !borrador().length) {
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="editar(m)">Actualizar propuesta</button>
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="retirar(m)">Retirar solicitud</button>
            }
          }
        </article>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (local?.mensaje(); as mensaje) { <p role="status">{{ mensaje }}</p> }
      @if (conflictoLocal(); as conflicto) {
        <p role="alert">{{ conflicto }}</p>
        <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="cancelar()">Descartar propuesta local</button>
      }
      @if ((puedeSolicitar() && (editando() || !enTramite())) || borrador().length) {
        @if (!borrador().length) {
          <button type="button" class="button button-secondary" (click)="preparar()">Solicitar modificación</button>
        } @else {
          <form #f="ngForm" class="detail-fields" [attr.inert]="ocupado() ? '' : null" (input)="recordar()" (change)="recordar()" (ngSubmit)="enviar()">
            <fieldset [disabled]="!puedeSolicitar() || !!conflictoLocal()"><legend>{{ editando() ? 'Actualizar' : 'Solicitar' }} modificación de {{ producto() }}</legend>
              @if (!editando()) {
                <div class="field"><label [for]="'ventana-' + productoId()">Ventana trimestral</label>
                  <select [id]="'ventana-' + productoId()" name="ventana" [(ngModel)]="ventana" required>
                    @for (t of [1, 4, 7, 10]; track t) { <option [value]="fechaTrimestre(t)">Trimestre {{ (t + 2) / 3 }}</option> }
                  </select>
                </div>
              }
              <p>Los meses anteriores a la ventana y lo ya ejecutado no cambian.</p>
              @for (a of borrador(); track a.id; let i = $index) {
                <fieldset><legend>{{ a.nueva ? 'Actividad nueva' : a.nombre }}</legend>
                  @if (!a.nueva) { <label><input type="checkbox" [name]="'excluir-' + i" [(ngModel)]="a.excluir" /> Excluir actividad</label> }
                  @if (!a.excluir) {
                    <div class="field"><label [for]="'nom-' + a.id">Actividad</label><input [id]="'nom-' + a.id" [name]="'nombre-' + i" [(ngModel)]="a.nombre" maxlength="250" required /></div>
                    <div class="field"><label [for]="'meta-' + a.id">Meta</label><input [id]="'meta-' + a.id" [name]="'meta-' + i" [(ngModel)]="a.meta" inputmode="decimal" required /></div>
                    <div class="field"><label [for]="'uni-' + a.id">Unidad</label>
                      <select [id]="'uni-' + a.id" [name]="'unidad-' + i" [(ngModel)]="a.unidad" required>
                        @for (u of unidadesMedida(); track u.codigo) { <option [value]="u.codigo">{{ u.nombre }}</option> }
                      </select></div>
                    <div class="field"><label [for]="'res-' + a.id">Responsable</label>
                      <select [id]="'res-' + a.id" [name]="'responsable-' + i" [(ngModel)]="a.responsableKey" required>
                        @for (r of responsables(); track clave(r)) { <option [value]="clave(r)">{{ r.sujeto }}</option> }
                      </select></div>
                    <div class="field"><label [for]="'ini-' + a.id">Inicio</label><input type="date" [id]="'ini-' + a.id" [name]="'inicio-' + i" [(ngModel)]="a.inicio" required /></div>
                    <div class="field"><label [for]="'fin-' + a.id">Fin</label><input type="date" [id]="'fin-' + a.id" [name]="'fin-' + i" [(ngModel)]="a.fin" required /></div>
                    @for (mes of meses; track mes; let m = $index) {
                      <label>{{ mes }} <input [name]="'mes-' + i + '-' + m" [ngModel]="a.meses[m]" (ngModelChange)="a.meses[m] = $event === '' ? null : $event" inputmode="decimal" /></label>
                    }
                  }
                </fieldset>
              }
              <button type="button" class="button button-secondary" (click)="agregar()">Agregar actividad</button>
              <div class="field"><label [for]="'just-mod-' + productoId()">Justificación</label>
                <textarea [id]="'just-mod-' + productoId()" name="justificacion" [(ngModel)]="justificacion" maxlength="1000" required></textarea></div>
              <button type="submit" class="button button-primary" [disabled]="ocupado() || f.invalid">{{ editando() ? 'Presentar de nuevo' : 'Presentar solicitud' }}</button>
              <button type="button" class="button button-secondary" (click)="cancelar()">Descartar propuesta local</button>
            </fieldset>
          </form>
        }
      }
    </details>`,
})
export class PoaModificaciones {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly drafts = inject(BorradoresLocales);
  private readonly destroy = inject(DestroyRef);
  private readonly cambioLocal = new Subject<void>();
  local: BorradorLocal<PropuestaLocal> | null = null;
  readonly conflictoLocal = signal('');
  private baseLocal = '';
  private solicitudLocal: string | null = null;
  private actualizadaLocal: string | null = null;
  readonly url = input.required<string>();
  readonly productoId = input.required<string>();
  readonly versionId = input<string | null>(null);
  readonly producto = input.required<string>();
  readonly anio = input.required<number>();
  readonly actividades = input.required<ActividadOficial[]>();
  readonly modificaciones = input.required<Modificacion[]>();
  readonly unidadesMedida = input.required<{ codigo: string; nombre: string }[]>();
  readonly responsables = input.required<PersonaRef[]>();
  readonly rol = input<string | undefined>(undefined);
  readonly puedeSolicitar = input(false);
  readonly cambiada = output<string>();
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly borrador = signal<Borrador[]>([]);
  readonly editando = signal<Modificacion | null>(null);
  readonly estados = estados;
  readonly etiquetas: Record<string, string> = { remitir: 'Remitir a Planificación', observar: 'Observar', rechazar: 'Rechazar', aplicar: 'Aprobar y aplicar' };
  readonly meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  readonly propias = computed(() => this.modificaciones().filter((m) => m.productoId === this.productoId()));
  readonly enTramite = computed(() => this.propias().some((m) => this.esPendiente(m)));
  private readonly vigentes = computed(() => this.actividades().filter((a) => a.productoId === this.productoId() && !a.excluida));
  ventana = '';
  justificacion = '';

  constructor() {
    this.session.contextChanged.pipe(takeUntilDestroyed()).subscribe(() => {
      this.cambioLocal.next();
      this.limpiar();
      this.local = null;
    });
    effect(() => {
      const recurso = `${this.url()}/${this.productoId()}`;
      const editable = this.puedeSolicitar();
      this.session.active();
      untracked(() => {
        this.cambioLocal.next();
        this.limpiar();
        this.local = this.drafts.abrir('modificacion-poa', recurso);
        if (editable) this.recuperar();
      });
    });
  }

  private recuperar() {
    const draft = this.local?.leer((v): v is PropuestaLocal => {
      if(!v || typeof v!=='object')return false;
      const p=v as Partial<PropuestaLocal>;
      return typeof p.ventana==='string' && typeof p.justificacion==='string' && (p.solicitudId===null || typeof p.solicitudId==='string')
        && (p.actualizadaEn===null || typeof p.actualizadaEn==='string') && Array.isArray(p.actividades) && p.actividades.length > 0
        && p.actividades.every(a=>a && typeof a.id==='string' && typeof a.nombre==='string' && typeof a.meta==='string'
          && typeof a.unidad==='string' && typeof a.inicio==='string' && typeof a.fin==='string' && typeof a.regla==='string'
          && typeof a.excluir==='boolean' && typeof a.responsableKey==='string' && a.responsable && typeof a.responsable.emisor==='string'
          && typeof a.responsable.sujeto==='string' && Array.isArray(a.meses) && a.meses.length===12 && a.meses.every(m=>m===null || typeof m==='string'));
    });
    if (!draft) return;
    this.ventana = draft.valor.ventana;
    this.justificacion = draft.valor.justificacion;
    this.borrador.set(draft.valor.actividades);
    this.baseLocal = draft.base;
    this.solicitudLocal = draft.valor.solicitudId;
    this.actualizadaLocal = draft.valor.actualizadaEn;
    if (this.solicitudLocal) {
      const actual = this.propias().find(m => m.id === this.solicitudLocal && m.propia && this.esPendiente(m));
      if (!actual || actual.actualizadaEn !== this.actualizadaLocal) {
        this.conflictoLocal.set('La solicitud cambió o ya no admite cambios. Conservamos tu propuesta para consulta.');
      } else {
        this.editando.set(actual);
      }
    } else if (this.enTramite()) {
      this.conflictoLocal.set('Ya hay una solicitud en trámite. Comprueba el expediente antes de descartar tu propuesta local.');
    }
    if (this.baseLocal !== (this.versionId() ?? '')) {
      this.conflictoLocal.set('El producto cambió de versión. Revisa la propuesta conservada y la planificación vigente antes de preparar otra solicitud.');
    }
  }

  recordar(incierto = false) {
    if (!this.borrador().length || !this.puedeSolicitar() || this.conflictoLocal()) return;
    this.local?.guardar({
      ventana: this.ventana, justificacion: this.justificacion, actividades: this.borrador(),
      solicitudId: this.solicitudLocal, actualizadaEn: this.actualizadaLocal,
    }, this.baseLocal, incierto);
  }

  private limpiar() {
    this.borrador.set([]);
    this.editando.set(null);
    this.justificacion = this.ventana = this.baseLocal = '';
    this.solicitudLocal = this.actualizadaLocal = null;
    this.conflictoLocal.set('');
    this.error.set('');
    this.ocupado.set(false);
  }

  clave(p: PersonaRef) { return JSON.stringify([p.emisor, p.sujeto]); }
  etiquetaEstado(estado: string) { return (estados as Record<string, string>)[estado] ?? estado; }
  esPendiente(m: Modificacion) { return pendientes.includes(m.estado); }
  fechaTrimestre(mes: number) { return `${this.anio()}-${String(mes).padStart(2, '0')}-01`; }
  resumen(meses: (string | null)[]) {
    return meses.map((v, i) => (v === null ? null : `${this.meses[i]} ${v}`)).filter(Boolean).join(', ') || 'Sin programación';
  }
  excluidas(m: Modificacion) {
    const ids = new Set(m.actividades.map((a) => a.id));
    return m.estado === 'aplicada' || !this.esPendiente(m) ? [] : this.vigentes().filter((a) => !ids.has(a.id)).map((a) => a.nombre);
  }
  acciones(m: Modificacion) {
    if (this.rol() === 'DirectorArea' && m.estado === 'presentada') return ['remitir', 'observar', 'rechazar'];
    if (this.rol() === 'DirectorPlanificacion' && m.estado === 'remitida') return ['aplicar', 'observar', 'rechazar'];
    return [];
  }
  puedeDecidir(m: Modificacion) { return this.acciones(m).length > 0; }

  preparar(base: ActividadPropuesta[] = this.vigentes()) {
    this.error.set('');
    this.ventana ||= this.fechaTrimestre(1);
    this.borrador.set(base.map((a) => ({ ...a, meses: [...a.meses], excluir: false, responsableKey: this.clave(a.responsable) })));
    this.baseLocal = this.versionId() ?? '';
  }

  editar(m: Modificacion) {
    if (this.borrador().length || !m.propia || !this.esPendiente(m) || !this.puedeSolicitar()) return;
    this.solicitudLocal = m.id;
    this.actualizadaLocal = m.actualizadaEn;
    this.editando.set(m);
    this.ventana = m.ventana;
    this.justificacion = m.justificacion;
    // Parte de la propuesta presentada, sobre la planificación vigente (RF-032: la base pudo cambiar).
    const ids = new Set(m.actividades.map((a) => a.id));
    this.preparar([...m.actividades, ...this.vigentes().filter((a) => !ids.has(a.id))]);
    this.borrador.update((b) => b.map((a) => ({ ...a, excluir: !ids.has(a.id) })));
    this.recordar();
  }

  agregar() {
    const [inicio, fin] = [`${this.anio()}-01-01`, `${this.anio()}-12-31`];
    this.borrador.update((b) => [...b, {
      id: crypto.randomUUID(), nombre: '', meta: '', unidad: '', responsable: { emisor: '', sujeto: '' }, inicio, fin,
      meses: Array<string | null>(12).fill(null), regla: 'acumulativa', nueva: true, excluir: false, responsableKey: '',
    }]);
    this.recordar();
  }

  cancelar() { this.local?.eliminar(); this.limpiar(); }

  enviar() {
    if (this.ocupado() || !this.puedeSolicitar() || !this.borrador().length || this.conflictoLocal() || (!this.editando() && this.enTramite())) return;
    if (this.baseLocal !== (this.versionId() ?? '')) {
      this.conflictoLocal.set('El producto cambió de versión. Se conserva tu propuesta para consulta.');
      return;
    }
    const actividades = this.borrador().filter((a) => !a.excluir).map((a) => {
      const responsable = this.responsables().find((r) => this.clave(r) === a.responsableKey) ?? a.responsable;
      return { id: a.id, nombre: a.nombre.trim(), meta: String(a.meta).trim(), unidad: a.unidad, responsable,
        inicio: a.inicio, fin: a.fin, meses: a.meses.map((v) => (v === null || String(v).trim() === '' ? null : String(v).trim())), regla: a.regla };
    });
    const editando = this.editando();
    const cuerpo = { productoId: this.productoId(), ventana: editando?.ventana ?? this.ventana, actividades, justificacion: this.justificacion.trim() };
    this.recordar(true);
    const solicitud = editando
      ? this.http.put(`${this.url()}/modificaciones/${editando.id}`, cuerpo)
      : this.http.post(`${this.url()}/modificaciones`, cuerpo);
    this.ejecutar(solicitud, editando ? 'Propuesta actualizada.' : 'Solicitud de modificación presentada.', () => this.cancelar());
  }

  retirar(m: Modificacion) {
    if (!this.ocupado()) this.ejecutar(this.http.post(`${this.url()}/modificaciones/${m.id}/retiro`, {}), 'Solicitud retirada.');
  }

  decidir(m: Modificacion, accion: string, motivo: string) {
    if (this.ocupado()) return;
    const mensajes: Record<string, string> = {
      remitir: 'Modificación remitida a Planificación.', observar: 'Modificación observada.',
      rechazar: 'Modificación rechazada.', aplicar: 'Modificación aplicada: hay una versión nueva del producto y del POA.',
    };
    this.ejecutar(this.http.post(`${this.url()}/modificaciones/${m.id}/decision`, { accion, motivo: motivo.trim() || null }), mensajes[accion]);
  }

  private ejecutar(request: ReturnType<HttpClient['post']>, mensaje: string, hecho?: () => void) {
    this.ocupado.set(true);
    this.error.set('');
    request.pipe(takeUntil(this.cambioLocal),takeUntil(this.session.contextChanged),takeUntilDestroyed(this.destroy)).subscribe({
      next: () => { hecho?.(); this.ocupado.set(false); this.cambiada.emit(mensaje); },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        if (hecho) this.recordar(e.status === 0 || e.status >= 500);
        const campos = e.error?.errors as Record<string, string[]> | undefined;
        this.error.set(Object.values(campos ?? {})[0]?.[0] ?? e.error?.title ?? 'No se pudo registrar la solicitud.');
      },
    });
  }
}
