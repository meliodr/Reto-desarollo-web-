import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, Observable } from 'rxjs';
import { Session } from '../auth/session';
import { RevisionExcelPoa } from './revision-excel-poa';
import { poaStateLabels } from './poa-state';

interface Responsable {
  emisor: string;
  sujeto: string;
}

interface Actividad {
  id: string;
  productoId: string;
  nombre: string;
  meta: string;
  unidad: string;
  inicio: string;
  fin: string;
  responsable: Responsable;
  meses: (string | null)[];
  regla: string;
}

interface Programacion {
  plan: {
    anio: number;
    estado: string;
    revision: number;
    inicio: string;
    fin: string;
    dependenciaId: string | null;
    presupuestoReferencia: string | null;
  };
  productos: { id: string; nombre: string; estado: string; versionId: string | null }[];
  actividades: Actividad[];
  responsables: Responsable[];
  composiciones: {composicionId:string; estado:string; motivo:string|null; versionId:string; numero:number; producto:string; poaVersion:number|null}[];
  historial: { revision: number; accion: string; estadoNuevo: string; motivo: string | null }[];
}

interface Organizacion {
  unidadesMedida: { codigo: string; nombre: string }[];
  dependencias: { id: string; nombre: string; activa: boolean }[];
}

const nextSteps: Record<string, string> = {
  borrador: 'Programa las actividades y envía el POA a revisión de área.',
  formulacion: 'Programa las actividades y envía el POA a revisión de área.',
  observado: 'Revisa el motivo de la devolución, corrige la programación y vuelve a enviarla.',
  en_revision: 'La Máxima Autoridad debe decidir sobre las versiones seleccionadas.',
  aprobado_area: 'Pendiente de consolidación del Director de Planificación.',
  consolidado: 'Pendiente de aprobación de la Máxima Autoridad.',
  aprobado: 'Pendiente de publicación por el Director de Planificación.',
};

const actions = {
  enviar: 'Presentar selección a la Máxima Autoridad',
  aprobar_area: 'Autorizar composición de área',
  devolver: 'Devolver con motivo',
  rechazar: 'Rechazar con motivo',
  consolidar: 'Consolidar',
  aprobar: 'Aprobar institucionalmente',
  publicar: 'Publicar POA',
};

type Action = keyof typeof actions;

@Component({
  imports: [FormsModule, RouterLink, RevisionExcelPoa],
  templateUrl: './poa-programacion.html',
  styleUrl: '../plan-detail.css',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class PoaProgramacion {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  readonly url = computed(() => `/api/v1/poas/${encodeURIComponent(this.params().get('id')!)}`);
  private readonly refresh = signal(0);
  readonly etag = signal('');
  readonly data = signal<Programacion | null>(null);
  readonly organization = signal<Organizacion | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly trimestres = [['Enero','Febrero','Marzo'],['Abril','Mayo','Junio'],['Julio','Agosto','Septiembre'],['Octubre','Noviembre','Diciembre']];
  readonly labels = poaStateLabels;
  readonly actionLabels = actions;
  readonly nextSteps = nextSteps;
  readonly editable = computed(() =>
    this.session.canFormulatePoa() && ['borrador', 'formulacion', 'observado'].includes(this.data()?.plan.estado ?? ''),
  );
  readonly area = computed(() => this.organization()?.dependencias.find((d) => d.id === this.data()?.plan.dependenciaId)?.nombre);
  readonly allowedActions = computed<Action[]>(() => {
    const role = this.session.active()?.rol;
    const state = this.data()?.plan.estado;
    if (this.editable() && role === 'DirectorPlanificacion') return ['enviar'];
    if (role === 'MaximaAutoridad' && state === 'en_revision') return ['aprobar_area', 'devolver', 'rechazar'];
    if (role === 'DirectorPlanificacion' && state === 'aprobado_area') return ['consolidar', 'devolver'];
    if (role === 'MaximaAutoridad' && state === 'consolidado') return ['aprobar', 'devolver', 'rechazar'];
    if (role === 'DirectorPlanificacion' && state === 'aprobado') return ['publicar'];
    return [];
  });

  readonly canAssignArea = computed(() =>
    this.editable() &&
    this.session.active()?.rol !== 'ResponsableArea' &&
    this.data()?.actividades.length === 0,
  );
  private savedAreaId = '';
  private savedActivity = this.emptyActivity();
  areaId = '';
  productName = '';
  reason = '';
  activity = { ...this.savedActivity, meses: [...this.savedActivity.meses] };

  constructor() {
    let previousUrl = '';
    effect((cleanup) => {
      const url = this.url();
      this.refresh();
      if (url !== previousUrl) {
        previousUrl = url;
        this.data.set(null);
        this.error.set('');
        this.message.set('');
        this.savedAreaId = this.areaId = '';
        this.productName = this.reason = '';
        this.clearActivity();
      }
      this.loading.set(true);
      const request = forkJoin({
        detail: this.http.get<Programacion>(`${url}/programacion`, { observe: 'response' }),
        organization: this.http.get<Organizacion>('/api/v1/organizacion'),
      }).subscribe({
        next: ({ detail, organization }) => {
          this.data.set(detail.body);
          const areaChanged = this.areaId !== this.savedAreaId;
          this.savedAreaId = detail.body?.plan.dependenciaId ?? '';
          if (!areaChanged) this.areaId = this.savedAreaId;
          this.organization.set(organization);
          this.etag.set(detail.headers.get('ETag') ?? '');
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.data.set(null);
          this.loading.set(false);
          this.showError(error);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  reload() {
    this.error.set('');
    this.refresh.update((counter) => counter + 1);
  }

  canLeave() {
    if (this.busy()) return false;
    return !this.hasPendingChanges() || window.confirm('¿Salir y descartar los cambios de este POA?');
  }

  beforeUnload(event: BeforeUnloadEvent) {
    if (this.busy() || this.hasPendingChanges()) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  private hasPendingChanges() {
    return this.areaId !== this.savedAreaId || !!this.productName || !!this.reason ||
      JSON.stringify(this.activity) !== JSON.stringify(this.savedActivity);
  }

  assignArea() {
    if (!this.canAssignArea() || this.busy() || !this.areaId) return;
    const dependenciaId = this.areaId;
    this.write(
      this.http.put(`${this.url()}/dependencia`, { dependenciaId }, this.headers()),
      'Dependencia asignada.',
      () => { this.savedAreaId = dependenciaId; },
    );
  }

  saveProduct() {
    if (!this.editable() || this.busy() || !this.productName.trim()) return;
    this.write(
      this.http.post(`${this.url()}/productos`, { nombre: this.productName }, this.headers()),
      'Producto agregado.',
      () => (this.productName = ''),
    );
  }

  editActivity({ responsable, ...activity }: Actividad) {
    if (JSON.stringify(this.activity) !== JSON.stringify(this.savedActivity) &&
        !window.confirm('¿Descartar los cambios de la actividad y abrir otra?')) return;
    this.savedActivity = { ...activity, responsableKey: this.responsibleKey(responsable) };
    this.activity = { ...this.savedActivity, meses: [...this.savedActivity.meses] };
  }

  clearActivity() {
    this.savedActivity = this.emptyActivity();
    this.activity = { ...this.savedActivity, meses: [...this.savedActivity.meses] };
  }

  saveActivity() {
    if (!this.editable() || this.busy()) return;
    const { id, responsableKey, ...values } = this.activity;
    const responsable = this.data()?.responsables.find((item) => this.responsibleKey(item) === responsableKey);
    if (!responsable) return;
    this.write(
      this.http.put(
        `${this.url()}/actividades/${id || crypto.randomUUID()}`,
        { ...values, meses: values.meses.map(v => v?.trim().replace(',', '.') || null), meta: values.meta.trim().replace(',', '.'), responsable },
        this.headers(),
      ),
      'Actividad guardada.',
      () => this.clearActivity(),
    );
  }

  readonly seleccion = new Set<string>();
  productActions(state: string): string[] {
    if (!['borrador','formulacion','observado'].includes(this.data()?.plan.estado ?? '')) return [];
    const role = this.session.active()?.rol;
    if ((state === 'borrador' || state === 'observado') && ['ResponsableArea','AnalistaPlanificacion','Planificador'].includes(role ?? '')) return ['remitir'];
    if (state === 'en_revision_area' && role === 'DirectorArea') return ['elevar','observar','rechazar'];
    if (state === 'en_revision_tecnica' && role === 'DirectorPlanificacion') return ['aprobar_tecnico','observar','rechazar'];
    return [];
  }
  readonly productLabels: Record<string,string> = {remitir:'Remitir a Área',elevar:'Elevar a Planificación',aprobar_tecnico:'Aprobar versión técnica',observar:'Observar',rechazar:'Rechazar',borrador:'Borrador',observado:'Observado',rechazado:'Rechazado',en_revision_area:'En revisión de Área',en_revision_tecnica:'En revisión técnica',aprobado_tecnico:'Aprobado técnicamente'};
  productTransition(id:string, accion:string, motivo:string) {
    if (this.busy()) return;
    this.write(this.http.post(`${this.url()}/productos/${id}/transiciones`,{accion,motivo},this.headers()), 'Decisión registrada.');
  }

  transition(action: Action) {
    if (!this.allowedActions().includes(action) || this.busy()) return;
    this.write(
      this.http.post(`${this.url()}/transiciones`, { accion: action, motivo: this.reason || null, versiones: action === 'enviar' ? [...this.seleccion] : null }, this.headers()),
      'Estado actualizado.',
      () => {this.reason = ''; this.seleccion.clear();},
    );
  }

  private headers() {
    return { headers: { 'If-Match': this.etag() } };
  }

  responsibleKey(responsible: Responsable) {
    return JSON.stringify([responsible.emisor, responsible.sujeto]);
  }

  private emptyActivity() {
    return { id: '', productoId: '', nombre: '', meta: '', unidad: '', regla: 'acumulativa', inicio: '', fin: '', meses: Array<string | null>(12).fill(null), responsableKey: '' };
  }

  private write(request: Observable<unknown>, message: string, done?: () => void) {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        done?.();
        this.busy.set(false);
        this.message.set(message);
        this.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.showError(error);
      },
    });
  }

  private readonly destroyRef = inject(DestroyRef);

  private showError(error: HttpErrorResponse) {
    const fields = error.error?.errors as Record<string, string[]> | undefined;
    this.error.set(Object.values(fields ?? {})[0]?.[0] ?? error.error?.title ?? 'No pudimos completar la operación.');
  }
}
