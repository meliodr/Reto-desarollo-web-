import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface Descarte {
  id: string;
  productoId: string;
  producto: string;
  versionBase: { id: string; numero: number };
  ventana: string;
  motivo: string;
  evidencia: { tipo: string; referencia: string; tieneArchivo: boolean };
  resumen: {
    actividades: { id: string; nombre: string; unidad: string; meta: number; reconocido: number; enRevision: number; pendiente: number;
      situacion: 'sin_ejecucion' | 'parcial' | 'ejecutada' }[];
    metasAfectadas: Record<string, number>;
  };
  estado: 'presentada' | 'aplicada' | 'rechazada' | 'retirada';
  propia: boolean;
  presentadaEn: string;
  decisiones: { estado: string; motivo: string | null; fecha: string }[];
  versionPoa: string | null;
}

const estados: Record<string, string> = { presentada: 'En Planificación', aplicada: 'Descarte aplicado', rechazada: 'Rechazado', retirada: 'Retirado' };
const situaciones: Record<string, string> = { sin_ejecucion: 'sin ejecución', parcial: 'ejecución parcial', ejecutada: 'ejecutada' };
const tipos = ['acta', 'pdf', 'contrato', 'excel', 'imagen', 'url'];

// RF-033: descarte de un producto con la evidencia de la decisión institucional; lo resuelve Planificación.
@Component({
  selector: 'sisplan-descartes',
  imports: [FormsModule],
  template: `
    <details [attr.aria-label]="'Descarte de ' + producto()">
      <summary>Descarte del producto · {{ propios().length }} solicitud(es)</summary>
      @for (d of propios(); track d.id) {
        <article class="detail-item">
          <h5>{{ estados[d.estado] }} · ventana {{ d.ventana }} · versión {{ d.versionBase.numero }}</h5>
          <p>Motivo: {{ d.motivo }}</p>
          <p>Evidencia ({{ d.evidencia.tipo }}): {{ d.evidencia.referencia }}
            @if (d.evidencia.tieneArchivo) { <button type="button" class="button button-secondary" (click)="descargar(d)">Descargar adjunto</button> }</p>
          <ul>
            @for (a of d.resumen.actividades; track a.id) {
              <li>{{ a.nombre }} · {{ situaciones[a.situacion] }} · meta {{ a.meta }} {{ a.unidad }}, reconocido {{ a.reconocido }},
                en revisión {{ a.enRevision }}, pendiente {{ a.pendiente }}</li>
            }
          </ul>
          <p>Metas afectadas: {{ metas(d) }}</p>
          @for (x of d.decisiones; track $index) { <p>{{ estados[x.estado] || x.estado }} · {{ x.fecha.slice(0, 10) }}@if (x.motivo) { · {{ x.motivo }} }</p> }
          @if (d.estado === 'presentada') {
            @if (puedeResolver()) {
              <input #motivo maxlength="1000" [attr.aria-label]="'Motivo de la resolución del descarte de ' + producto()" placeholder="Motivo (obligatorio para rechazar)" />
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="decidir(d, 'aplicar', motivo.value)">Aplicar descarte</button>
              <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="decidir(d, 'rechazar', motivo.value)">Rechazar</button>
            }
            @if (d.propia) { <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="retirar(d)">Retirar solicitud</button> }
          }
        </article>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (puedeSolicitar() && !enTramite()) {
        <form #f="ngForm" class="detail-fields" [attr.inert]="ocupado() ? '' : null" (ngSubmit)="solicitar()">
          <fieldset><legend>Solicitar descarte de {{ producto() }}</legend>
            <p>Solo procede si la institución ya decidió discontinuarlo. El sistema calcula las actividades ejecutadas, pendientes y las metas afectadas.</p>
            <div class="field"><label [for]="'ventana-d-' + productoId()">Ventana trimestral</label>
              <select [id]="'ventana-d-' + productoId()" name="ventana" [(ngModel)]="ventana" required>
                @for (t of [1, 4, 7, 10]; track t) { <option [value]="fechaTrimestre(t)">Trimestre {{ (t + 2) / 3 }}</option> }
              </select></div>
            <div class="field"><label [for]="'motivo-d-' + productoId()">Motivo</label>
              <textarea [id]="'motivo-d-' + productoId()" name="motivo" [(ngModel)]="motivo" maxlength="1000" required></textarea></div>
            <div class="field"><label [for]="'tipo-d-' + productoId()">Tipo de evidencia</label>
              <select [id]="'tipo-d-' + productoId()" name="tipo" [(ngModel)]="tipo" required>
                @for (t of tipos; track t) { <option [value]="t">{{ t }}</option> }
              </select></div>
            <div class="field"><label [for]="'ref-d-' + productoId()">Referencia de la decisión</label>
              <input [id]="'ref-d-' + productoId()" name="referencia" [(ngModel)]="referencia" maxlength="2048" required /></div>
            @if (tipo !== 'url') {
              <div class="field"><label [for]="'arch-d-' + productoId()">Archivo (opcional, hasta 5 MiB)</label>
                <input type="file" [id]="'arch-d-' + productoId()" (change)="elegir($event)" /></div>
            }
            <button type="submit" class="button button-primary" [disabled]="ocupado() || f.invalid">Presentar descarte</button>
          </fieldset>
        </form>
      }
    </details>`,
})
export class PoaDescartes {
  private readonly http = inject(HttpClient);
  readonly url = input.required<string>();
  readonly productoId = input.required<string>();
  readonly producto = input.required<string>();
  readonly anio = input.required<number>();
  readonly descartes = input.required<Descarte[]>();
  readonly puedeSolicitar = input(false);
  readonly puedeResolver = input(false);
  readonly cambiada = output<string>();
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly estados = estados;
  readonly situaciones = situaciones;
  readonly tipos = tipos;
  readonly propios = computed(() => this.descartes().filter((d) => d.productoId === this.productoId()));
  readonly enTramite = computed(() => this.propios().some((d) => d.estado === 'presentada'));
  ventana = '';
  motivo = '';
  tipo = 'acta';
  referencia = '';
  archivo: string | null = null;

  fechaTrimestre(mes: number) { return `${this.anio()}-${String(mes).padStart(2, '0')}-01`; }
  metas(d: Descarte) { return Object.entries(d.resumen.metasAfectadas).map(([u, v]) => `${v} ${u}`).join(', ') || 'ninguna'; }

  async elegir(evento: Event) {
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    if (!archivo) { this.archivo = null; return; }
    if (archivo.size > 5 * 1024 * 1024) { this.error.set('El archivo supera 5 MiB.'); this.archivo = null; return; }
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    let binario = '';
    bytes.forEach((b) => (binario += String.fromCharCode(b)));
    this.archivo = btoa(binario);
  }

  solicitar() {
    if (this.ocupado()) return;
    const evidencia = { tipo: this.tipo, referencia: this.referencia.trim(), archivo: this.tipo === 'url' ? null : this.archivo };
    this.enviar(this.http.post(`${this.url()}/descartes`, {
      productoId: this.productoId(), ventana: this.ventana || this.fechaTrimestre(1), motivo: this.motivo.trim(), evidencia,
    }), 'Descarte presentado a Planificación.', () => { this.motivo = this.referencia = ''; this.archivo = null; });
  }

  descargar(d: Descarte) {
    this.http.get(`${this.url()}/descartes/${d.id}/archivo`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const enlace = document.createElement('a');
        enlace.href = URL.createObjectURL(blob);
        enlace.download = `descarte-${d.id}.${d.evidencia.tipo}`;
        enlace.click();
        setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
      },
      error: () => this.error.set('No se pudo descargar el adjunto del descarte.'),
    });
  }

  retirar(d: Descarte) {
    if (!this.ocupado()) this.enviar(this.http.post(`${this.url()}/descartes/${d.id}/retiro`, {}), 'Descarte retirado.');
  }

  decidir(d: Descarte, accion: 'aplicar' | 'rechazar', motivo: string) {
    if (this.ocupado()) return;
    this.enviar(this.http.post(`${this.url()}/descartes/${d.id}/decision`, { accion, motivo: motivo.trim() || null }),
      accion === 'aplicar' ? 'Descarte aplicado: el producto sale de la versión oficial nueva.' : 'Descarte rechazado.');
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
