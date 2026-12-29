import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BorradorRecuperado, conservarBorrador } from '../auth/borradores-memoria';

interface Objetivo { id: string; codigo: string; nombre: string; activo: boolean }
interface Eje { id: string; nombre: string; activo: boolean; orden: number; objetivos: Objetivo[] }
interface Hallazgo { codigo: string; detalle: string }
interface Constancia { id: string; tipo: 'vinculo' | 'resolucion'; ejeId: string | null; objetivoId: string | null;
  resolucion: string | null; motivo: string | null; hallazgos: Hallazgo[]; fecha: string }
export interface ProductoAlineado {
  productoId: string; producto: string; ejeDeclarado: string | null; ejeId: string | null; objetivoId: string | null;
  resolucion: string | null; hallazgos: Hallazgo[]; sugerencias: { ejeId: string; nombre: string; motivo: string }[];
  pendiente: boolean; historial: Constancia[];
}
export interface Alineacion { peiVersionId: string | null; ejes: Eje[]; productos: ProductoAlineado[] }

interface Formulario { eje: string; objetivo: string; decision: string; correcto: string; objetivoCorrecto: string; motivo: string }

const resoluciones: Record<string, string> = {
  equivalencia_confirmada: 'Equivalencia confirmada', corregido: 'Corregido', incompatible: 'Incompatible',
  sin_correspondencia: 'Sin correspondencia', inaplicable: 'Inaplicable',
};

// RF-034/RF-035/RF-036: alineación de los productos con la versión del PEI del POA. Las sugerencias no se asignan solas.
@Component({
  selector: 'sisplan-alineacion',
  imports: [FormsModule, BorradorRecuperado],
  styleUrl: '../plan-detail.css',
  styles: '.panel { padding: clamp(1rem, 1rem + 1vw, 1.75rem); display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; } label { display: grid; gap: .35rem; min-width: 0; font-weight: 600; } button { justify-self: start; }',
  template: `
    @if (datos()?.peiVersionId) {
      <section class="panel" aria-labelledby="alineacion-titulo">
        <h2 id="alineacion-titulo">Alineación con el PEI · {{ pendientes() }} pendiente(s)</h2>
        <sisplan-borrador-recuperado [de]="borrador" (descartar)="formularios = {}; borrador.limpiar()" />
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @for (p of datos()!.productos; track p.productoId) {
          <article class="detail-item">
            <h3>{{ p.producto }}</h3>
            <p>Eje declarado: {{ p.ejeDeclarado || 'no declarado' }}</p>
            <p>Vínculo: {{ nombreEje(p.ejeId) }}@if (p.objetivoId) { · objetivo {{ nombreObjetivo(p.objetivoId) }} }
              @if (p.resolucion) { · {{ resoluciones[p.resolucion] }} }</p>
            @if (p.hallazgos.length) {
              <ul [attr.aria-label]="'Hallazgos de ' + p.producto">@for (h of p.hallazgos; track h.codigo) { <li>{{ h.detalle }}</li> }</ul>
            }
            @if (p.pendiente && p.sugerencias.length) {
              <p>Sugerencia (no asignada): {{ sugerencias(p) }}</p>
            }
            @if (puedeVincular() && vinculable(p.productoId)) {
              <form class="detail-fields" (ngSubmit)="vincular(p)">
                <label>Eje <select [name]="'eje-' + p.productoId" [(ngModel)]="f(p).eje" (ngModelChange)="f(p).objetivo = ''" [attr.aria-label]="'Eje de ' + p.producto">
                  <option value="">Selecciona un eje</option>
                  @for (e of activos(); track e.id) { <option [value]="e.id">{{ e.orden }}. {{ e.nombre }}</option> }
                </select></label>
                <label>Objetivo (opcional) <select [name]="'objetivo-' + p.productoId" [(ngModel)]="f(p).objetivo" [attr.aria-label]="'Objetivo de ' + p.producto">
                  <option value="">Sin objetivo</option>
                  @for (o of objetivosDe(f(p).eje); track o.id) { <option [value]="o.id">{{ o.codigo }} · {{ o.nombre }}</option> }
                </select></label>
                <button type="submit" class="button button-secondary" [disabled]="ocupado() || !f(p).eje">Vincular</button>
              </form>
            }
            @if (puedeResolver() && p.pendiente) {
              <form class="detail-fields" (ngSubmit)="resolver(p)">
                <label>Resolución <select [name]="'decision-' + p.productoId" [(ngModel)]="f(p).decision" [attr.aria-label]="'Resolución de ' + p.producto">
                  @for (r of opciones; track r) { <option [value]="r">{{ resoluciones[r] }}</option> }
                </select></label>
                @if (f(p).decision === 'corregido') {
                  <label>Eje correcto <select [name]="'correcto-' + p.productoId" [(ngModel)]="f(p).correcto" (ngModelChange)="f(p).objetivoCorrecto = ''" [attr.aria-label]="'Eje correcto de ' + p.producto">
                    <option value="">Selecciona un eje</option>
                    @for (e of activos(); track e.id) { <option [value]="e.id">{{ e.orden }}. {{ e.nombre }}{{ sugerido(p, e.id) ? ' (sugerido)' : '' }}</option> }
                  </select></label>
                  <label>Objetivo <select [name]="'objetivo-correcto-' + p.productoId" [(ngModel)]="f(p).objetivoCorrecto" [attr.aria-label]="'Objetivo correcto de ' + p.producto">
                    <option value="">Sin objetivo</option>
                    @for (o of objetivosDe(f(p).correcto); track o.id) { <option [value]="o.id">{{ o.codigo }} · {{ o.nombre }}</option> }
                  </select></label>
                }
                <label>Criterio <input [name]="'motivo-' + p.productoId" [(ngModel)]="f(p).motivo" maxlength="1000" required [attr.aria-label]="'Criterio de la resolución de ' + p.producto" /></label>
                <button type="submit" class="button button-secondary" [disabled]="ocupado() || !f(p).motivo.trim() || (f(p).decision === 'corregido' && !f(p).correcto)">Registrar resolución</button>
              </form>
            }
            @if (p.historial.length) {
              <details><summary>Constancias ({{ p.historial.length }})</summary>
                <ul>@for (h of p.historial; track h.id) {
                  <li>{{ h.fecha.slice(0, 10) }} · {{ h.tipo === 'vinculo' ? 'Vínculo con ' + nombreEje(h.ejeId) : resoluciones[h.resolucion!] }}@if (h.motivo) { · {{ h.motivo }} }</li>
                }</ul>
              </details>
            }
          </article>
        }
      </section>
    }`,
})
export class PoaAlineacion implements OnInit {
  private readonly http = inject(HttpClient);
  readonly url = input.required<string>();
  readonly productos = input.required<{ id: string; estado: string }[]>();
  readonly puedeVincular = input(false);
  readonly puedeResolver = input(false);
  readonly datos = signal<Alineacion | null>(null);
  readonly error = signal('');
  readonly ocupado = signal(false);
  formularios: Record<string, Formulario> = {};
  readonly borrador = conservarBorrador({
    nombre: () => this.url() + '/alineacion',
    enCurso: () => this.ocupado(),
    leer: () => (this.datos()?.productos ?? []).flatMap((p) => {
      const f = this.formularios[p.productoId];
      return f && JSON.stringify(f) !== JSON.stringify(this.enBlanco(p)) ? [[p.productoId, { ...f }] as [string, Formulario]] : [];
    }),
    restaurar: (previos) => {
      for (const [id, f] of previos) {
        // Un eje u objetivo retirado de la versión vigente tiene que elegirse de nuevo.
        if (!this.activos().some((e) => e.id === f.eje)) f.eje = '';
        if (!this.activos().some((e) => e.id === f.correcto)) f.correcto = '';
        if (!this.objetivosDe(f.eje).some((o) => o.id === f.objetivo)) f.objetivo = '';
        if (!this.objetivosDe(f.correcto).some((o) => o.id === f.objetivoCorrecto)) f.objetivoCorrecto = '';
        this.formularios[id] = f;
      }
    },
  });
  readonly resoluciones = resoluciones;
  readonly opciones = Object.keys(resoluciones);
  readonly activos = computed(() => (this.datos()?.ejes ?? []).filter((e) => e.activo));
  readonly pendientes = computed(() => (this.datos()?.productos ?? []).filter((p) => p.pendiente).length);

  ngOnInit() { this.cargar(); }

  cargar() {
    this.http.get<Alineacion>(`${this.url()}/alineacion`).subscribe({
      next: (datos) => { this.datos.set(datos); if (this.puedeVincular() || this.puedeResolver()) this.borrador.recuperar(); },
      error: () => this.error.set('No se pudo consultar la alineación con el PEI.'),
    });
  }

  vinculable(producto: string) { return ['borrador', 'observado'].includes(this.productos().find((p) => p.id === producto)?.estado ?? ''); }
  nombreEje(id: string | null) { return id ? (this.datos()?.ejes.find((e) => e.id === id)?.nombre ?? 'eje no disponible') : 'sin eje'; }
  nombreObjetivo(id: string) {
    const o = this.datos()?.ejes.flatMap((e) => e.objetivos).find((x) => x.id === id);
    return o ? `${o.codigo} · ${o.nombre}` : 'no disponible';
  }
  // Estado de los formularios por producto; el eje parte del vínculo actual y nada se elige en automático.
  f(p: ProductoAlineado): Formulario {
    return (this.formularios[p.productoId] ??= this.enBlanco(p));
  }
  private enBlanco(p: ProductoAlineado): Formulario {
    return { eje: p.ejeId ?? '', objetivo: p.objetivoId ?? '', decision: 'equivalencia_confirmada', correcto: '', objetivoCorrecto: '', motivo: '' };
  }
  sugerencias(p: ProductoAlineado) { return p.sugerencias.map((s) => `${s.nombre} (${s.motivo})`).join('; '); }
  sugerido(p: ProductoAlineado, eje: string) { return p.sugerencias.some((s) => s.ejeId === eje); }
  objetivosDe(eje: string) { return this.activos().find((e) => e.id === eje)?.objetivos.filter((o) => o.activo) ?? []; }

  vincular(p: ProductoAlineado) {
    const f = this.f(p);
    this.enviar(p, `${p.productoId}/vinculo`, { ejeId: f.eje, objetivoId: f.objetivo || null });
  }

  resolver(p: ProductoAlineado) {
    const f = this.f(p);
    const corregido = f.decision === 'corregido';
    this.enviar(p, `${p.productoId}/resolucion`, {
      resolucion: f.decision, motivo: f.motivo.trim(),
      ejeId: corregido ? f.correcto : null, objetivoId: corregido ? f.objetivoCorrecto || null : null,
    });
  }

  private enviar(p: ProductoAlineado, ruta: string, cuerpo: object) {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.http.post(`${this.url()}/alineacion/${ruta}`, cuerpo).subscribe({
      next: () => { delete this.formularios[p.productoId]; if (!this.borrador.hayCambios()) this.borrador.limpiar(); this.ocupado.set(false); this.cargar(); },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        const campos = e.error?.errors as Record<string, string[]> | undefined;
        this.error.set(Object.values(campos ?? {})[0]?.[0] ?? e.error?.title ?? 'No se pudo registrar la alineación.');
      },
    });
  }
}
