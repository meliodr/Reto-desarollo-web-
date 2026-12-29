import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BorradorRecuperado, conservarBorrador } from '../auth/borradores-memoria';

export interface Persona { emisor: string; sujeto: string; nombre?: string; dependenciaId?: string }
export interface Unidad { id: string; nombre: string }
export interface Conformidad { estado: 'conforme' | 'denegada'; por: string; en: string; motivo: string | null }
export interface Participacion {
  id: string;
  actividadId: string;
  persona: Persona;
  responsabilidad: string;
  avanzar: boolean;
  evidenciar: boolean;
  estado: 'propuesta' | 'autorizada' | 'retirada';
  propuestaPor: string;
  propuestaEn: string;
  decididaPor: string | null;
  decididaEn: string | null;
  unidadOrigenId: string | null;
  requiereConformidad: boolean;
  conformidad: Conformidad | null;
}

const estados: Record<Participacion['estado'], string> = {
  propuesta: 'Propuesta, pendiente de autorización del Director de Área',
  autorizada: 'Autorizada por el Director de Área',
  retirada: 'Retirada',
};

// RF-019: proponer involucrados de una actividad. La propuesta no concede acceso; el Director de
// Área la autoriza al elevar el producto y el acceso nace con la versión técnica aprobada.
@Component({
  selector: 'sisplan-participaciones',
  imports: [FormsModule, BorradorRecuperado],
  styleUrl: '../plan-detail.css',
  template: `
    <section [attr.aria-label]="'Involucrados de ' + actividad()">
      <h4>Involucrados</h4>
      @if (vigentes().length === 0) { <p>Sin involucrados propuestos.</p> }
      <ul>
        @for (p of vigentes(); track p.id) {
          <li>
            {{ p.persona.sujeto }} · {{ p.responsabilidad }} ·
            {{ p.avanzar ? 'registra avances' : 'no registra avances' }} ·
            {{ p.evidenciar ? 'aporta evidencias' : 'no aporta evidencias' }} ·
            <strong>{{ estados[p.estado] }}</strong>
            @if (p.requiereConformidad) {
              · Procede de {{ nombreUnidad(p.unidadOrigenId) }}:
              {{ p.conformidad ? (p.conformidad.estado === 'conforme' ? 'conformidad registrada' : 'conformidad denegada · ' + p.conformidad.motivo) : 'falta la conformidad de su Director' }}
            }
            @if (editable()) {
              <button type="button" class="button button-secondary" [disabled]="ocupado()"
                [attr.aria-label]="'Retirar a ' + p.persona.sujeto" (click)="retirar(p)">Retirar</button>
            }
          </li>
        }
      </ul>
      @if (retiradas().length) { <p>{{ retiradas().length }} propuesta(s) retirada(s) conservadas en el historial.</p> }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (editable()) {
        @if (involucrados().length === 0) {
          <p>No hay personas con acceso de Involucrado en esta institución.</p>
        } @else {
          <form #f="ngForm" class="detail-fields" [attr.inert]="ocupado() ? '' : null" (ngSubmit)="proponer()">
            <sisplan-borrador-recuperado [de]="borrador" (descartar)="vaciar(); borrador.limpiar()" />
            <div class="field"><label [for]="'persona-' + actividadId()">Persona</label>
              <select [id]="'persona-' + actividadId()" name="persona" [(ngModel)]="persona" (ngModelChange)="unidadOrigenId = unidadRegistrada() ?? ''" required>
                <option value="">Seleccionar persona</option>
                @for (i of involucrados(); track clave(i)) { <option [value]="clave(i)">{{ i.nombre ? i.nombre + ' · ' : '' }}{{ i.sujeto }} · {{ i.emisor }}</option> }
              </select>
            </div>
            <div class="field"><label [for]="'unidad-' + actividadId()">Unidad de procedencia</label>
              <select [id]="'unidad-' + actividadId()" name="unidad" [(ngModel)]="unidadOrigenId" [disabled]="!!unidadRegistrada()" required>
                <option value="">Seleccionar unidad</option>
                @for (u of unidades(); track u.id) { <option [value]="u.id">{{ u.nombre }}</option> }
              </select>
            </div>
            <div class="field"><label [for]="'responsabilidad-' + actividadId()">Responsabilidad</label>
              <input [id]="'responsabilidad-' + actividadId()" name="responsabilidad" [(ngModel)]="responsabilidad" maxlength="500" required />
            </div>
            <label><input type="checkbox" name="avanzar" [(ngModel)]="avanzar" /> Puede registrar avances</label>
            <label><input type="checkbox" name="evidenciar" [(ngModel)]="evidenciar" /> Puede aportar evidencias</label>
            <button type="submit" class="button button-secondary" [disabled]="ocupado() || f.invalid">Proponer involucrado</button>
          </form>
        }
      }
    </section>`,
})
export class PoaParticipaciones implements OnInit {
  private readonly http = inject(HttpClient);
  readonly url = input.required<string>();
  readonly etag = input.required<string>();
  readonly actividadId = input.required<string>();
  readonly actividad = input.required<string>();
  readonly participaciones = input.required<Participacion[]>();
  readonly involucrados = input.required<Persona[]>();
  readonly unidades = input<Unidad[]>([]);
  readonly editable = input(false);
  readonly cambiada = output<string>();
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly estados = estados;
  readonly propias = computed(() => this.participaciones().filter((p) => p.actividadId === this.actividadId()));
  readonly vigentes = computed(() => this.propias().filter((p) => p.estado !== 'retirada'));
  readonly retiradas = computed(() => this.propias().filter((p) => p.estado === 'retirada'));
  persona = '';
  unidadOrigenId = '';
  responsabilidad = '';
  avanzar = false;
  evidenciar = false;
  // Guardar otra ficha del POA vuelve a montar este formulario. La propuesta sigue aquí.
  readonly borrador = conservarBorrador({
    nombre: () => this.url() + '/participacion/' + this.actividadId(),
    enCurso: () => this.ocupado(),
    leer: () => ({ persona: this.persona, unidadOrigenId: this.unidadOrigenId, responsabilidad: this.responsabilidad,
      avanzar: this.avanzar, evidenciar: this.evidenciar }),
    restaurar: (previa) => {
      Object.assign(this, previa);
      if (!this.involucrados().some((i) => this.clave(i) === this.persona)) this.persona = '';
      this.unidadOrigenId = this.unidadRegistrada() ?? (this.unidades().some((u) => u.id === this.unidadOrigenId) ? this.unidadOrigenId : '');
    },
  });

  ngOnInit() { if (this.editable()) this.borrador.recuperar(); }

  vaciar() {
    this.persona = this.unidadOrigenId = this.responsabilidad = '';
    this.avanzar = this.evidenciar = false;
  }

  clave(p: Persona) { return JSON.stringify([p.emisor, p.sujeto]); }
  nombreUnidad(id: string | null) { return this.unidades().find((u) => u.id === id)?.nombre ?? 'otra unidad'; }

  unidadRegistrada() { return this.involucrados().find(i => this.clave(i) === this.persona)?.dependenciaId; }

  proponer() {
    const persona = this.involucrados().find((i) => this.clave(i) === this.persona);
    if (!persona || !this.unidadOrigenId || !this.responsabilidad.trim() || this.ocupado()) return;
    this.enviar(this.http.post(`${this.url()}/participaciones`, {
      actividadId: this.actividadId(), emisor: persona.emisor, sujeto: persona.sujeto, responsabilidad: this.responsabilidad.trim(),
      avanzar: this.avanzar, evidenciar: this.evidenciar, unidadOrigenId: this.unidadOrigenId,
    }, { headers: { 'If-Match': this.etag() } }), 'Involucrado propuesto.', () => { this.vaciar(); this.borrador.limpiar(); });
  }

  retirar(p: Participacion) {
    if (this.ocupado()) return;
    this.enviar(this.http.post(`${this.url()}/participaciones/${p.id}/retiro`, {},
      { headers: { 'If-Match': this.etag() } }), 'Propuesta retirada.');
  }

  private enviar(request: ReturnType<HttpClient['post']>, mensaje: string, hecho?: () => void) {
    this.ocupado.set(true);
    this.error.set('');
    request.subscribe({
      next: () => { hecho?.(); this.ocupado.set(false); this.cambiada.emit(mensaje); },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        const campos = e.error?.errors as Record<string, string[]> | undefined;
        this.error.set(Object.values(campos ?? {})[0]?.[0] ?? e.error?.title ?? 'No se pudo guardar la propuesta.');
      },
    });
  }
}
