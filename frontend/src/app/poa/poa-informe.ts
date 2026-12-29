import { MemoriaVista } from '../auth/memoria-vista';
import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription, takeUntil } from 'rxjs';
import { Session } from '../auth/session';

export interface ResultadoInforme {
  poaId: string; productoId: string; producto: string; actividadId: string; actividad: string;
  responsable: string; ejeId: string | null; eje: string | null;
  regla: string | null; programado: number | null; declarado: number | null; verificado: number | null;
  cumplimiento: number | null; semaforo: string | null; estado: string;
  sinProgramacion: boolean; metaCero: boolean; sinDeclaracion: boolean; sinReglaValidada: boolean;
  detalleMensual: {periodo: string; programado: number | null; declarado: number | null; verificado: number | null; estado: string}[] | null;
}
interface Totales { programado: number | null; declarado: number | null; verificado: number | null; cumplimiento: number | null; }
interface GrupoInforme {
  dimension?: { clave: string | null; nombre: string } | null;
  regla: string | null; unidad: string; actividades: number;
  distribucion: { verde: number; amarillo: number; rojo: number; noAplica: number; sinReglaValidada: number };
  totales: Totales | null; resultados: ResultadoInforme[] | null;
}
export interface InformePoa {
  anio: number; trimestre: number | null; desde: string; hasta: string;
  version: number | null; versiones: number[];
  areas: { dependenciaId: string; area: string; grupos: GrupoInforme[] }[];
  institucion: { grupos: GrupoInforme[] };
}

@Component({
  imports: [FormsModule, RouterLink, DecimalPipe],
  templateUrl: './poa-informe.html',
  styleUrl: './poa-informe.css',
})
export class PoaInforme {
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);
  readonly data = signal<InformePoa | null>(null);
  readonly opciones = signal<InformePoa | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly labels: Record<string, string> = { verde: 'Verde', amarillo: 'Amarillo', rojo: 'Rojo', no_aplica: 'No aplica' };
  reglaTexto(regla: string | null) {
    return ({ acumulativa: 'Aportes acumulativos', valor_final: 'Valor al corte', reduccion: 'Reducción · sin fórmula validada', maximo: 'Máximo · sin fórmula validada', promedio: 'Promedio · sin fórmula validada' } as Record<string, string>)[regla ?? ''] ?? 'Sin regla validada';
  }
  readonly estados: Record<string, string> = {
    sin_programacion: 'Sin programación', sin_declaracion: 'Sin declaración',
    sin_evidencia: 'Sin evidencia', pendiente: 'Verificación pendiente',
    verificada: 'Verificada', rechazada: 'Rechazada',
  };
  readonly opcionesEstado = Object.entries(this.estados);
  expandido = false;
  agruparPor = '';
  readonly agrupacionConsultada = signal('');
  nombreGrupo(grupo: GrupoInforme) {
    const dimension = grupo.dimension;
    if (!dimension) return '';
    const clave = dimension.clave ?? '';
    switch (this.agrupacionConsultada()) {
      case 'estado': return this.estados[clave] ?? dimension.nombre;
      case 'semaforo': return this.labels[clave] ?? dimension.nombre;
      default: return dimension.nombre;
    }
  }
  readonly versionConsultada = signal('');
  anio: number | null = new Date().getFullYear();
  trimestre = '';
  version = '';
  estado = '';
  area = '';
  producto = '';
  responsable = '';
  eje = '';
  semaforo = '';
  get filtrosAvanzadosActivos() {
    return [this.estado, this.agruparPor, this.area, this.producto, this.responsable, this.eje, this.semaforo]
      .filter(Boolean).length;
  }
  private request?: Subscription;
  private contexto = '';
  private periodoOpciones = '';
  readonly filas = computed(() => this.data()?.areas.flatMap(a => a.grupos.flatMap(g => g.resultados ?? [])) ?? []);
  private readonly filasOpciones = computed(() => this.opciones()?.areas.flatMap(a => a.grupos.flatMap(g => g.resultados ?? [])) ?? []);
  readonly productos = computed(() => [...new Map(this.filasOpciones().map(r => [r.productoId, r.producto])).entries()]);
  readonly responsables = computed(() => [...new Set(this.filasOpciones().map(r => r.responsable))].sort());
  readonly ejes = computed(() => [...new Map(this.filasOpciones().filter(r => r.ejeId).map(r => [r.ejeId!, r.eje ?? 'Eje vinculado'])).entries()]);

  private criterios() {
    return { anio: this.anio, trimestre: this.trimestre, version: this.version,
      estado: this.estado, agruparPor: this.agruparPor, area: this.area, producto: this.producto,
      responsable: this.responsable, eje: this.eje, semaforo: this.semaforo, expandido: this.expandido };
  }
  private readonly memoria = inject(MemoriaVista).abrir<ReturnType<PoaInforme['criterios']>>('informe');

  constructor() {
    this.destroy.onDestroy(() => {
      if (this.contexto && this.session.poa()) this.memoria.guardar(this.criterios());
    });
    this.session.contextChanged.pipe(takeUntilDestroyed()).subscribe(() => this.limpiarContexto());
    effect(() => {
      const activa = this.session.active();
      const permitido = this.session.poa();
      untracked(() => {
        if (!permitido || !activa) { this.limpiarContexto(); return; }
        const contexto = JSON.stringify([activa.id, activa.rol, activa.dependenciaId]);
        if (contexto !== this.contexto) {
          this.limpiarContexto(); this.contexto = contexto;
          const previo = this.memoria.leer();
          if (previo) Object.assign(this, previo);
          this.consultar(Boolean(previo));
        }
      });
    });
  }

  consultar(recuperar = false) {
    this.request?.unsubscribe();
    this.error.set(''); this.data.set(null);
    if (!this.session.poa()) return;
    if (this.anio === null || !Number.isInteger(this.anio) || this.anio < 1 || this.anio > 9999) {
      this.loading.set(false); this.error.set('Indica un año entero entre 1 y 9999.'); return;
    }
    if (!recuperar && this.anio !== this.opciones()?.anio) this.version = '';
    const version = this.version;
    const agruparPor = this.agruparPor;
    const periodo = JSON.stringify([this.anio, this.trimestre, version]);
    const nuevasOpciones = periodo !== this.periodoOpciones;
    // Reconstruye opciones autorizadas sin conservar resultados ni ampliar el ámbito.
    const previo = recuperar ? this.criterios() : null;
    if (nuevasOpciones) this.limpiarFiltros();
    const sinFiltros = !this.area && !this.producto && !this.responsable && !this.eje && !this.semaforo && !this.estado;
    let params = new HttpParams().set('anio', this.anio);
    for (const [key, value] of Object.entries({ trimestre: this.trimestre, version, agruparPor, estado: this.estado,
      dependenciaId: this.area, productoId: this.producto,
      responsable: this.responsable, ejeId: this.eje, semaforo: this.semaforo })) {
      if (value) params = params.set(key, value);
    }
    this.loading.set(true);
    this.request = this.http.get<InformePoa>('/api/v1/poas/informe', { params })
      .pipe(takeUntil(this.session.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
        next: informe => {
          if (previo && nuevasOpciones) {
            this.opciones.set(informe);
            this.periodoOpciones = periodo;
            if (informe.areas.some(a => a.dependenciaId === previo.area)) this.area = previo.area;
            if (this.productos().some(([id]) => id === previo.producto)) this.producto = previo.producto;
            if (this.responsables().includes(previo.responsable)) this.responsable = previo.responsable;
            if (this.ejes().some(([id]) => id === previo.eje)) this.eje = previo.eje;
            this.semaforo = previo.semaforo;
            if (this.area || this.producto || this.responsable || this.eje || this.semaforo) {
              this.consultar();
              return;
            }
          }
          this.agrupacionConsultada.set(agruparPor);
          this.versionConsultada.set(version);
          this.data.set(informe); this.loading.set(false);
          if (nuevasOpciones || sinFiltros) { this.opciones.set(informe); this.periodoOpciones = periodo; }
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          if (previo) Object.assign(this, previo);
          const fields = error.error?.errors as Record<string, string[]> | undefined;
          this.error.set(Object.values(fields ?? {}).flat().join(' ') || error.error?.title || 'No se pudo consultar el informe. Conservamos los filtros para que puedas reintentar.');
        },
      });
  }

  restablecer() { this.agruparPor = ''; this.version = ''; this.estado = ''; this.limpiarFiltros(); this.consultar(); }
  private limpiarFiltros() { this.area = ''; this.producto = ''; this.responsable = ''; this.eje = ''; this.semaforo = ''; }
  private limpiarContexto() {
    this.expandido = false;
    this.request?.unsubscribe(); this.contexto = ''; this.periodoOpciones = '';
    this.agruparPor = ''; this.agrupacionConsultada.set('');
    this.version = ''; this.estado = ''; this.versionConsultada.set('');
    this.limpiarFiltros(); this.data.set(null); this.opciones.set(null); this.loading.set(false); this.error.set('');
  }
}
