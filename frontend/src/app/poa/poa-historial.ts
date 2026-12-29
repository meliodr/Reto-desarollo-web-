import { HttpClient } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';

interface Autor { emisor: string; sujeto: string }
export interface PeriodoHistorial {
  periodo: string; actividadId: string; actividad: string; unidad: string; regla: string;
  versionPoa: number | null; versionProducto: number | null; programado: number | null; declarado: number | null;
  verificado: number | null; situacion: string; verificacion: string | null;
  explicacion: { resultado: string; desviacion: string | null; consecuencia: string | null; accionCorrectiva: string | null } | null;
  evidencias: { id: string; version: number; tipo: string; referencia: string; estado: string; autor: string; fecha: string }[];
  autor: Autor | null; registradaEn: string | null;
}
interface Campo { campo: string; antes: unknown; despues: unknown }
interface Cambio { actividadId?: string; actividad?: string; cambio: string; campos?: Campo[]; campo?: string; antes?: unknown; despues?: unknown }
export interface HistorialProducto {
  productoId: string; producto: string;
  ejecucion: { periodos: PeriodoHistorial[]; evaluaciones: { trimestre: string; registradoEn: string; autor: Autor; actividades: unknown[] }[] };
  planificacion: {
    revisiones?: { revision: number; anterior: string; estado: string; motivo: string | null; autor: Autor;
      fecha: string; version: number | null; versionId: string | null }[];
    versiones: { id: string; numero: number; nombre: string; aprobadaEn: string; autor: Autor; versionesPoa: number[] }[];
    diferencias: { desde: number; hasta: number; fecha: string; autor: Autor; cambios: Cambio[] }[];
    decisiones: { expediente: string; id: string; estado: string; motivo: string; solicitante: Autor; presentadaEn: string;
      decisiones: { estado: string; motivo?: string; fecha: string; sujeto?: string }[] }[];
  };
}

const situaciones: Record<string, string> = {
  sin_programacion: 'Sin programación', por_ejecutar: 'Por ejecutar', programada_sin_ejecucion: 'Programada sin ejecución',
  ejecucion_sin_programacion: 'Ejecución sin programación', completada: 'Meta alcanzada', parcial: 'Meta incumplida',
};
const verificaciones: Record<string, string> = {
  sin_evidencia: 'sin evidencia', pendiente: 'verificación pendiente', verificada: 'verificada', rechazada: 'rechazada',
};
const expedientes: Record<string, string> = { modificacion: 'Modificación', reprogramacion: 'Reprogramación', descarte: 'Descarte' };

// RF-041: la ejecución por período y la historia de planificación se consultan por separado.
@Component({
  selector: 'sisplan-historial-producto',
  styles: `
    .version-change { margin-block: .75rem; padding: .75rem; border-inline-start: .25rem solid currentColor; background: color-mix(in srgb, currentColor 5%, transparent); }
    .change-values { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: .5rem; }
    .change-values > div { min-width: 0; padding: .5rem; border: 1px solid currentColor; overflow-wrap: anywhere; }
    .change-values dt { font-weight: 700; }
    .change-values dd { margin: .25rem 0 0; white-space: pre-wrap; }
    .change-values .after { border-inline-start-width: .25rem; }
  `,
  template: `
    @if (!datos()) {
      <button type="button" class="button button-secondary" (click)="cargar()" [disabled]="cargando()"
        [attr.aria-label]="'Consultar historial de ' + producto()">Consultar historial</button>
      @if (error()) { <p role="alert">{{ error() }}</p> }
    } @else {
      <section class="panel" [attr.aria-label]="'Historial de ' + producto()">
        <h3>Historial de ejecución</h3>
        @if (datos()!.ejecucion.periodos.length === 0) { <p>Sin períodos programados ni resultados.</p> }
        <ul>
          @for (p of datos()!.ejecucion.periodos; track p.actividadId + p.periodo) {
            <li>
              <strong>{{ mes(p.periodo) }} · {{ p.actividad }}</strong>:
              programado {{ p.programado ?? '—' }} {{ p.unidad }}@if (p.versionProducto) { (versión {{ p.versionProducto }}) }
              · declarado {{ p.declarado ?? '—' }} · verificado {{ p.verificado ?? '—' }} · {{ situaciones[p.situacion] }}
              @if (p.verificacion) { · {{ verificaciones[p.verificacion] }} }
              @if (p.explicacion) {
                <br />Resultado: {{ p.explicacion.resultado }}
                @if (p.explicacion.desviacion) { · Desviación: {{ p.explicacion.desviacion }} }
                @if (p.explicacion.consecuencia) { · Consecuencia: {{ p.explicacion.consecuencia }} }
                @if (p.explicacion.accionCorrectiva) { · Acción correctiva: {{ p.explicacion.accionCorrectiva }} }
              }
              @for (e of p.evidencias; track e.id) { <br />Evidencia {{ e.version }} ({{ e.tipo }}): {{ e.referencia }} · {{ e.estado }} }
            </li>
          }
        </ul>
        @if (datos()!.ejecucion.evaluaciones.length) {
          <h4>Evaluaciones trimestrales</h4>
          <ul>@for (e of datos()!.ejecucion.evaluaciones; track e.trimestre) { <li>{{ mes(e.trimestre) }} · cerrada el {{ fecha(e.registradoEn) }}</li> }</ul>
        }
        <h3>Historial de planificación</h3>
        <ul aria-label="Versiones">
          @for (v of datos()!.planificacion.versiones; track v.id) {
            <li>Versión {{ v.numero }} · {{ fecha(v.aprobadaEn) }} · {{ v.autor.sujeto }}@if (v.versionesPoa.length) { · POA oficial {{ v.versionesPoa.join(', ') }} }</li>
          }
        </ul>
        @for (d of datos()!.planificacion.diferencias; track d.hasta) {
          <section class="version-change" [attr.aria-label]="'Cambios entre versiones ' + d.desde + ' y ' + d.hasta">
            <h4>Versión {{ d.desde }} → versión {{ d.hasta }}</h4>
            <ul>@for (c of d.cambios; track $index) {
              <li>
                <strong>{{ c.actividad || 'Producto' }} · {{ cambioTipo(c.cambio) }}</strong>
                @if (c.cambio === 'renombrado') { <dl class="change-values"><div><dt>Antes</dt><dd>{{ c.antes ?? '—' }}</dd></div><div class="after"><dt>Después</dt><dd>{{ c.despues ?? '—' }}</dd></div></dl> }
                @for (x of c.campos ?? []; track x.campo) { <dl class="change-values"><div><dt>{{ x.campo }} · Antes</dt><dd>{{ x.antes ?? '—' }}</dd></div><div class="after"><dt>{{ x.campo }} · Después</dt><dd>{{ x.despues ?? '—' }}</dd></div></dl> }
              </li>
            } @empty { <li>Sin cambios registrados.</li> }</ul>
          </section>
        }
        @if (datos()!.planificacion.revisiones?.length) {
          <h4>Revisión inicial del producto</h4>
          <ol aria-label="Revisión inicial del producto">
            @for (r of datos()!.planificacion.revisiones; track r.revision) {
              <li>Revisión {{ r.revision }} · {{ r.anterior.replaceAll('_', ' ') }} → {{ r.estado.replaceAll('_', ' ') }}
                @if (r.version) { · Versión {{ r.version }} }
                <br />{{ fecha(r.fecha) }} · {{ r.autor.sujeto }}
                @if (r.motivo) { <br />{{ r.motivo }} }
              </li>
            }
          </ol>
        }
        <h4>Decisiones</h4>
        <ul aria-label="Decisiones">
          @for (d of datos()!.planificacion.decisiones; track d.id) {
            <li>{{ expedientes[d.expediente] }} · {{ d.estado }} · {{ d.motivo }} · {{ fecha(d.presentadaEn) }} · {{ d.solicitante.sujeto }}
              @for (x of d.decisiones; track $index) { <br />{{ x.estado }}@if (x.motivo) { · {{ x.motivo }} } · {{ fecha(x.fecha) }} }
            </li>
          } @empty { <li>Sin expedientes.</li> }
        </ul>
      </section>
    }`,
})
export class PoaHistorial {
  private readonly http = inject(HttpClient);
  readonly url = input.required<string>();
  readonly productoId = input.required<string>();
  readonly producto = input.required<string>();
  readonly datos = signal<HistorialProducto | null>(null);
  readonly cargando = signal(false);
  readonly error = signal('');
  readonly situaciones = situaciones;
  readonly verificaciones = verificaciones;
  readonly expedientes = expedientes;

  cargar() {
    this.cargando.set(true); this.error.set('');
    this.http.get<HistorialProducto>(`${this.url()}/productos/${this.productoId()}/historial`).subscribe({
      next: (datos) => { this.datos.set(datos); this.cargando.set(false); },
      error: () => { this.error.set('No se pudo consultar el historial del producto.'); this.cargando.set(false); },
    });
  }

  mes(periodo: string) { return periodo.slice(0, 7); }
  fecha(valor: string) { return valor.slice(0, 10); }
  cambioTipo(tipo: string) { return ({ modificada: 'modificada', renombrado: 'nombre modificado', excluida: 'excluida', agregada: 'agregada' } as Record<string, string>)[tipo] ?? tipo; }
  cambio(c: Cambio): string {
    if (c.cambio === 'renombrado') return `Producto renombrado: ${c.antes} → ${c.despues}`;
    if (c.cambio !== 'modificada') return `${c.actividad}: ${c.cambio}`;
    return `${c.actividad}: ` + (c.campos ?? []).map((x) => `${x.campo} ${x.antes ?? '—'} → ${x.despues ?? '—'}`).join('; ');
  }
}
