import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntil } from 'rxjs';
import { BorradorLocal, BorradoresLocales } from '../auth/borradores-locales';
import { Session } from '../auth/session';

interface ObjetivoFinal {
  id: string; codigo: string; nombre: string;
  indicadores: {id: string; nombre: string; unidad: string | null; meta: number | null;
    medicion: {id: string; fin: string; valor: number | null; cumple: boolean | null; evidenciaUrl: string; revisionFicha: number | null} | null}[];
  riesgos: {id: string; nombre: string; descripcion: string; cerrado: boolean; mitigacion: string | null}[];
}
interface Balance { id: string; estado: string; balance: string; }
interface PropuestaFinal { resultadosFinales: string; riesgos: string; leccionesAprendidas: string; objetivos: Balance[]; }
export interface ContextoEvaluacionFinal {
  plan: {peiId: string; versionId: string; nombre: string; numero: number; fin: string; concluido: boolean; ultimaPublicada: boolean};
  objetivos: ObjetivoFinal[];
  puedeRegistrar: boolean;
  evaluacion: {id: string; versionId: string; fecha: string; sujeto: string; emisor: string; datos: PropuestaFinal & {contexto: ObjetivoFinal[]}} | null;
}

@Component({
  imports: [FormsModule, RouterLink, DatePipe, DecimalPipe],
  templateUrl: './pei-evaluacion-final.html',
  styleUrls: ['../plan-detail.css', './pei-evaluacion-final.css'],
})
export class PeiEvaluacionFinal {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  private readonly drafts = inject(BorradoresLocales);
  private readonly destroy = inject(DestroyRef);
  private readonly params = toSignal(this.route.paramMap, {initialValue: this.route.snapshot.paramMap});
  readonly peiId = computed(() => this.params().get('id')!);
  readonly versionId = computed(() => this.params().get('versionId')!);
  private readonly url = computed(() => `/api/v1/pei-versiones/${encodeURIComponent(this.versionId())}/evaluacion-final`);
  private readonly refresh = signal(0);
  readonly data = signal<ContextoEvaluacionFinal | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  local: BorradorLocal<PropuestaFinal> | null = null;
  form = this.vacio();
  readonly estados: Record<string, string> = {logrado: 'Logrado', pendiente: 'Pendiente', no_evaluable: 'No evaluable'};
  readonly contexto = computed(() => this.data()?.evaluacion?.datos.contexto ?? this.data()?.objetivos ?? []);
  private recuperado = false;

  constructor() {
    let previous = '';
    this.session.contextChanged.pipe(takeUntilDestroyed()).subscribe(() => {this.data.set(null); this.error.set(''); this.busy.set(false);});
    effect(cleanup => {
      const url = this.url(), scope = this.session.draftScope(), activa = this.session.active();
      this.refresh();
      const contexto = JSON.stringify([url, scope, activa?.rol, activa?.dependenciaId]);
      if (contexto !== previous) {
        previous = contexto; this.form = this.vacio(); this.recuperado = false; this.busy.set(false);
        this.local = this.drafts.abrir('evaluacion-final-pei', this.versionId()); this.message.set('');
      }
      this.data.set(null); this.error.set(''); this.loading.set(true);
      if (!this.session.pei()) {this.loading.set(false); return;}
      const request = this.http.get<ContextoEvaluacionFinal>(url).pipe(takeUntil(this.session.contextChanged)).subscribe({
        next: data => {
          this.loading.set(false);
          if (data.plan.peiId !== this.peiId() || data.plan.versionId !== this.versionId()) {
            this.error.set('La evaluación no corresponde a la versión solicitada.'); return;
          }
          this.data.set(data);
          if (!this.recuperado) {
            this.recuperado = true;
            this.form.objetivos = data.objetivos.map(o => ({id: o.id, estado: '', balance: ''}));
            const propuesta = this.local?.leer((v): v is PropuestaFinal => this.validarLocal(v));
            if (propuesta) this.form = propuesta.valor;
          }
        },
        error: (e: HttpErrorResponse) => { this.loading.set(false); this.showError(e); },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  balance(id: string) { return this.form.objetivos.find(o => o.id === id); }
  registrado(id: string) { return this.data()?.evaluacion?.datos.objetivos.find(o => o.id === id); }
  recordar(incierto = false) {
    if (this.data()?.puedeRegistrar) this.local?.guardar(this.form, this.versionId(), incierto);
  }
  limpiarLocal() { this.local?.eliminar(); this.form = this.vacio(); this.form.objetivos = (this.data()?.objetivos ?? []).map(o => ({id:o.id,estado:'',balance:''})); }
  reload() { this.refresh.update(n => n + 1); }

  guardar() {
    if (this.busy() || !this.data()?.puedeRegistrar) return;
    const actuales = this.data()!.objetivos.map(o => o.id).sort();
    if (JSON.stringify(this.form.objetivos.map(o => o.id).sort()) !== JSON.stringify(actuales)) {
      this.error.set('Los objetivos de la propuesta cambiaron. Conservamos el borrador; consulta la versión vigente antes de registrar.'); return;
    }
    this.recordar(true); this.busy.set(true); this.error.set(''); this.message.set('');
    this.http.post(this.url(), this.form).pipe(takeUntil(this.session.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {this.local?.eliminar(); this.busy.set(false); this.message.set('Evaluación final registrada con la versión y los resultados consultados.'); this.reload();},
      error: (e: HttpErrorResponse) => {this.busy.set(false); this.recordar(e.status === 0 || e.status >= 500); this.showError(e);},
    });
  }

  private showError(e: HttpErrorResponse) {
    const fields = e.error?.errors as Record<string,string[]> | undefined;
    this.error.set(Object.values(fields ?? {}).flat().join(' ') || e.error?.title || 'No se pudo consultar o registrar la evaluación. La propuesta local se conserva.');
  }
  private vacio(): PropuestaFinal { return {resultadosFinales:'',riesgos:'',leccionesAprendidas:'',objetivos:[]}; }
  private validarLocal(v: unknown): v is PropuestaFinal {
    if (!v || typeof v !== 'object') return false;
    const p = v as Partial<PropuestaFinal>;
    return typeof p.resultadosFinales === 'string' && typeof p.riesgos === 'string' && typeof p.leccionesAprendidas === 'string'
      && Array.isArray(p.objetivos) && p.objetivos.every(o => !!o && typeof o.id === 'string' && typeof o.estado === 'string' && typeof o.balance === 'string');
  }
}
