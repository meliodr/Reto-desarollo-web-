import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BorradorRecuperado, conTexto, conservarBorrador } from '../auth/borradores-memoria';
import { Conformidad, Persona, Unidad } from './poa-participaciones';

export interface CambioParticipacion {
  id: string;
  productoId: string;
  versionId: string;
  tipo: 'agregar' | 'sustituir' | 'retirar';
  entrante: Persona | null;
  saliente: Persona | null;
  unidadOrigenId: string | null;
  requiereConformidad: boolean;
  responsabilidad: string | null;
  avanzar: boolean;
  evidenciar: boolean;
  actividades: string[];
  justificacion: string;
  estado: 'presentada' | 'aplicada' | 'rechazada' | 'retirada';
  solicitante: string;
  presentadaEn: string;
  conformidad: Conformidad | null;
  decididaPor: string | null;
  decididaEn: string | null;
  motivo: string | null;
}

export interface ParticipanteVigente {
  actividadId: string;
  versionId: string;
  persona: Persona;
  avanzar: boolean;
  evidenciar: boolean;
  responsabilidad: string | null;
  activa: boolean;
}

const tipos = { agregar: 'Agregar', sustituir: 'Sustituir', retirar: 'Retirar' } as const;
const estados = {
  presentada: 'En trámite', aplicada: 'Aplicada', rechazada: 'Rechazada', retirada: 'Retirada por quien la presentó',
} as const;

// RF-020: cambio de participantes de un producto aprobado. La participación solo cambia al aplicarse.
@Component({
  selector: 'sisplan-cambios-participacion',
  imports: [FormsModule, BorradorRecuperado],
  styleUrl: '../plan-detail.css',
  styles: 'fieldset.detail-fields { align-items: start; } .ancho { grid-column: 1 / -1; } fieldset > .button { justify-self: start; }',
  template: `
    <details [open]="abierto()" [attr.aria-label]="'Cambios de participantes de ' + producto()">
      <summary>Participantes y cambios · {{ vigentes().length }} vigente(s)</summary>
      <sisplan-borrador-recuperado [de]="borrador" (descartar)="vaciar(); motivos = {}; borrador.limpiar()" />
      <ul>
        @for (p of vigentes(); track p.actividadId + p.persona.sujeto) {
          <li>{{ p.persona.sujeto }} · {{ nombreActividad(p.actividadId) }} · {{ p.responsabilidad || 'Sin responsabilidad registrada' }}</li>
        }
      </ul>
      @for (c of cambiosProducto(); track c.id) {
        <article class="detail-item">
          <h5>{{ tipos[c.tipo] }} · {{ estados[c.estado] }}</h5>
          @if (c.saliente) { <p>Sale: {{ c.saliente.sujeto }}</p> }
          @if (c.entrante) { <p>Entra: {{ c.entrante.sujeto }} · {{ c.responsabilidad }}</p> }
          <p>Actividades: {{ nombresActividades(c.actividades) }}</p>
          <p>Justificación: {{ c.justificacion }}</p>
          @if (c.requiereConformidad) {
            <p>Unidad de procedencia: {{ nombreUnidad(c.unidadOrigenId) }} ·
              {{ c.conformidad ? (c.conformidad.estado === 'conforme' ? 'conformidad registrada' : 'conformidad denegada · ' + c.conformidad.motivo) : 'falta la conformidad de su Director' }}</p>
          }
          @if (c.motivo) { <p>Motivo de la decisión: {{ c.motivo }}</p> }
          @if (c.estado === 'presentada') {
            @if (puedeDecidir()) {
              <input #motivo maxlength="1000" [ngModel]="motivos[c.id]" (ngModelChange)="motivos[c.id] = $event" [attr.aria-label]="'Motivo de la decisión sobre ' + tipos[c.tipo]" placeholder="Motivo (obligatorio para rechazar)" />
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="decidir(c, true, motivo.value)">Aplicar cambio</button>
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="decidir(c, false, motivo.value)">Rechazar cambio</button>
            }
            @if (puedeSolicitar()) {
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="retirar(c)">Retirar solicitud</button>
            }
          }
        </article>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (puedeSolicitar()) {
        <form #f="ngForm" class="detail-fields" [attr.inert]="ocupado() ? '' : null" (ngSubmit)="solicitar()">
          <fieldset class="detail-fields"><legend>Solicitar cambio de participantes</legend>
            <div class="field"><label [for]="'tipo-' + productoId()">Cambio</label>
              <select [id]="'tipo-' + productoId()" name="tipo" [(ngModel)]="tipo" required>
                <option value="agregar">Agregar</option><option value="sustituir">Sustituir</option><option value="retirar">Retirar</option>
              </select>
            </div>
            @if (tipo !== 'agregar') {
              <div class="field"><label [for]="'saliente-' + productoId()">Persona que deja de participar</label>
                <select [id]="'saliente-' + productoId()" name="saliente" [(ngModel)]="saliente" required>
                  <option value="">Seleccionar persona</option>
                  @for (p of personasVigentes(); track clave(p)) { <option [value]="clave(p)">{{ p.nombre ? p.nombre + ' · ' : '' }}{{ p.sujeto }} · {{ p.emisor }}</option> }
                </select>
              </div>
            }
            @if (tipo !== 'retirar') {
              <div class="field"><label [for]="'entrante-' + productoId()">Persona que se incorpora</label>
                <select [id]="'entrante-' + productoId()" name="entrante" [(ngModel)]="entrante" (ngModelChange)="unidadOrigenId = unidadRegistrada() ?? ''" required>
                  <option value="">Seleccionar persona</option>
                  @for (p of involucrados(); track clave(p)) { <option [value]="clave(p)">{{ p.nombre ? p.nombre + ' · ' : '' }}{{ p.sujeto }} · {{ p.emisor }}</option> }
                </select>
              </div>
              <div class="field"><label [for]="'origen-' + productoId()">Unidad de procedencia</label>
                <select [id]="'origen-' + productoId()" name="origen" [(ngModel)]="unidadOrigenId" [disabled]="!!unidadRegistrada()" required>
                  <option value="">Seleccionar unidad</option>
                  @for (u of unidades(); track u.id) { <option [value]="u.id">{{ u.nombre }}</option> }
                </select>
              </div>
              <div class="field"><label [for]="'resp-' + productoId()">Responsabilidad propuesta</label>
                <input [id]="'resp-' + productoId()" name="responsabilidad" [(ngModel)]="responsabilidad" maxlength="500" required />
              </div>
              <label><input type="checkbox" name="avanzar" [(ngModel)]="avanzar" /> Puede registrar avances</label>
              <label><input type="checkbox" name="evidenciar" [(ngModel)]="evidenciar" /> Puede aportar evidencias</label>
            }
            <fieldset class="ancho"><legend>Actividades aplicables</legend>
              @for (a of actividades(); track a.id) {
                <label><input type="checkbox" [checked]="seleccion.has(a.id)" (change)="alternar(a.id)" /> {{ a.nombre }}</label>
              }
            </fieldset>
            <div class="field ancho"><label [for]="'just-' + productoId()">Justificación</label>
              <textarea [id]="'just-' + productoId()" name="justificacion" [(ngModel)]="justificacion" maxlength="1000" required></textarea>
            </div>
            <button type="submit" class="button button-secondary" [disabled]="ocupado() || f.invalid || seleccion.size === 0">Presentar solicitud</button>
          </fieldset>
        </form>
      }
    </details>`,
})
export class PoaCambiosParticipacion implements OnInit {
  private readonly http = inject(HttpClient);
  readonly url = input.required<string>();
  readonly productoId = input.required<string>();
  readonly producto = input.required<string>();
  readonly actividades = input.required<{ id: string; nombre: string }[]>();
  readonly cambios = input.required<CambioParticipacion[]>();
  readonly participantes = input.required<ParticipanteVigente[]>();
  readonly involucrados = input.required<Persona[]>();
  readonly unidades = input.required<Unidad[]>();
  readonly puedeSolicitar = input(false);
  readonly puedeDecidir = input(false);
  readonly cambiada = output<string>();
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly tipos = tipos;
  readonly estados = estados;
  private readonly ids = computed(() => new Set(this.actividades().map((a) => a.id)));
  readonly vigentes = computed(() => this.participantes().filter((p) => p.activa && this.ids().has(p.actividadId)));
  readonly personasVigentes = computed(() => {
    const unicas = new Map(this.vigentes().map((p) => [this.clave(p.persona), p.persona]));
    return [...unicas.values()];
  });
  readonly cambiosProducto = computed(() => this.cambios().filter((c) => c.productoId === this.productoId()));
  tipo: CambioParticipacion['tipo'] = 'agregar';
  entrante = '';
  saliente = '';
  unidadOrigenId = '';
  responsabilidad = '';
  avanzar = false;
  evidenciar = false;
  justificacion = '';
  readonly seleccion = new Set<string>();
  motivos: Record<string, string> = {};
  readonly abierto = signal(false);
  readonly borrador = conservarBorrador({
    nombre: () => this.url() + '/cambio-participantes/' + this.productoId(),
    enCurso: () => this.ocupado(),
    leer: () => ({ tipo: this.tipo, entrante: this.entrante, saliente: this.saliente, unidadOrigenId: this.unidadOrigenId,
      responsabilidad: this.responsabilidad, avanzar: this.avanzar, evidenciar: this.evidenciar, justificacion: this.justificacion,
      actividades: [...this.seleccion], motivos: conTexto(this.motivos) }),
    restaurar: ({ actividades, ...previo }) => {
      Object.assign(this, previo);
      // Las personas, actividades y solicitudes pudieron cambiar desde que se escribió.
      if (!this.persona(this.entrante, this.involucrados())) this.entrante = '';
      if (!this.persona(this.saliente, this.personasVigentes())) this.saliente = '';
      this.unidadOrigenId = this.unidadRegistrada() ?? (this.unidades().some((u) => u.id === this.unidadOrigenId) ? this.unidadOrigenId : '');
      for (const id of actividades) if (this.ids().has(id)) this.seleccion.add(id);
      for (const id of Object.keys(this.motivos)) {
        if (this.cambiosProducto().find((c) => c.id === id)?.estado !== 'presentada') delete this.motivos[id];
      }
    },
  });

  ngOnInit() {
    if (this.puedeSolicitar() || this.puedeDecidir()) this.borrador.recuperar();
    this.abierto.set(this.borrador.recuperado());
  }

  vaciar() {
    this.tipo = 'agregar';
    this.entrante = this.saliente = this.unidadOrigenId = this.responsabilidad = this.justificacion = '';
    this.avanzar = this.evidenciar = false;
    this.seleccion.clear();
  }

  clave(p: Persona) { return JSON.stringify([p.emisor, p.sujeto]); }
  nombreActividad(id: string) { return this.actividades().find((a) => a.id === id)?.nombre ?? id; }
  nombresActividades(ids: string[]) { return ids.map((id) => this.nombreActividad(id)).join(' · '); }
  nombreUnidad(id: string | null) { return this.unidades().find((u) => u.id === id)?.nombre ?? 'otra unidad'; }
  alternar(id: string) { if (!this.seleccion.delete(id)) this.seleccion.add(id); }

  private persona(clave: string, lista: Persona[]) { return lista.find((p) => this.clave(p) === clave) ?? null; }

  unidadRegistrada() { return this.persona(this.entrante, this.involucrados())?.dependenciaId; }

  solicitar() {
    if (this.ocupado()) return;
    const entra = this.tipo !== 'retirar', sale = this.tipo !== 'agregar';
    const entrante = entra ? this.persona(this.entrante, this.involucrados()) : null;
    const saliente = sale ? this.persona(this.saliente, this.personasVigentes()) : null;
    if ((entra && !entrante) || (sale && !saliente) || this.seleccion.size === 0 || !this.justificacion.trim()) return;
    this.enviar(this.http.post(`${this.url()}/participaciones/cambios`, {
      productoId: this.productoId(), tipo: this.tipo, saliente,
      entrante: entrante ? {emisor: entrante.emisor, sujeto: entrante.sujeto} : null,
      unidadOrigenId: entra ? this.unidadOrigenId : null, responsabilidad: entra ? this.responsabilidad.trim() : null,
      avanzar: entra && this.avanzar, evidenciar: entra && this.evidenciar,
      actividades: [...this.seleccion], justificacion: this.justificacion.trim(),
    }), 'Solicitud de cambio presentada.', () => this.vaciar());
  }

  retirar(c: CambioParticipacion) {
    if (!this.ocupado()) this.enviar(this.http.post(`${this.url()}/participaciones/cambios/${c.id}/retiro`, {}), 'Solicitud retirada.');
  }

  decidir(c: CambioParticipacion, aplicar: boolean, motivo: string) {
    if (this.ocupado()) return;
    this.enviar(this.http.post(`${this.url()}/participaciones/cambios/${c.id}/decision`, { aplicar, motivo: motivo.trim() || null }),
      aplicar ? 'Cambio de participantes aplicado.' : 'Cambio de participantes rechazado.', () => { delete this.motivos[c.id]; });
  }

  private enviar(request: ReturnType<HttpClient['post']>, mensaje: string, hecho?: () => void) {
    this.ocupado.set(true);
    this.error.set('');
    request.subscribe({
      next: () => { hecho?.(); this.ocupado.set(false); this.cambiada.emit(mensaje); },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        const campos = e.error?.errors as Record<string, string[]> | undefined;
        this.error.set(Object.values(campos ?? {})[0]?.[0] ?? e.error?.title ?? 'No se pudo registrar la solicitud.');
      },
    });
  }
}
