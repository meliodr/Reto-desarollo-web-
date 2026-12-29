import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, Observable } from 'rxjs';
import { Session } from '../auth/session';
import { BorradorRecuperado, conTexto, conservarBorrador } from '../auth/borradores-memoria';
import { BorradorLocal, BorradoresLocales } from '../auth/borradores-locales';
import { RevisionExcelPoa } from './revision-excel-poa';
import { poaStateLabels } from './poa-state';
import { Participacion, PoaParticipaciones, Persona, Unidad } from './poa-participaciones';
import { CambioParticipacion, ParticipanteVigente, PoaCambiosParticipacion } from './poa-cambios-participacion';
import { Modificacion, PoaModificaciones } from './poa-modificaciones';
import { Descarte, PoaDescartes } from './poa-descartes';
import { PoaAlineacion } from './poa-alineacion';
import { PoaHistorial } from './poa-historial';

interface Responsable {
  emisor: string;
  sujeto: string;
}

interface FichaLocal { id: string; nombre: string; descripcion: string; responsable: string; area?: string; }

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
  excluida?: boolean;
  indicadorOperativo: string | null;
  medioVerificacion: string | null;
  tareas: string | null;
}

interface Producto {
  id: string;
  nombre: string;
  estado: string;
  versionId: string | null;
  descripcion: string | null;
  responsablePrincipal: Responsable | null;
  dependenciaId?: string | null;
  puedeRetirar?: boolean;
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
    multiArea?: boolean;
  };
  productos: Producto[];
  actividades: Actividad[];
  responsables: Responsable[];
  areasFormulacion?: { id: string; nombre: string; responsables: Responsable[] }[];
  composiciones: {composicionId:string; puedeRetirar?:boolean; estado:string; motivo:string|null; versionId:string; numero:number; producto:string; poaVersion:number|null; area:string; dependenciaId:string}[];
  historial: { revision: number; accion: string; fecha?: string; sujeto?: string; estadoNuevo: string; motivo: string | null }[];
  participaciones: Participacion[];
  involucrados: Persona[];
  unidades: Unidad[];
  cambiosParticipacion: CambioParticipacion[];
  participantesVigentes: ParticipanteVigente[];
}

interface Organizacion {
  unidadesMedida: { codigo: string; nombre: string }[];
  dependencias: { id: string; nombre: string; activa: boolean }[];
}

const nextSteps: Record<string, string> = {
  borrador: 'Programa las actividades y remite la composición al Director de Área.',
  formulacion: 'Programa las actividades y remite la composición al Director de Área.',
  observado: 'Revisa el motivo de la devolución, corrige la selección y vuelve a remitirla.',
  en_revision: 'Pendiente de decisión del Director de Área.',
  aprobado_area: 'Pendiente de consolidación del Director de Planificación.',
  consolidado: 'Pendiente de aprobación de la Máxima Autoridad.',
  aprobado: 'Pendiente de publicación por el Director de Planificación.',
};

const actions = {
  retirar: 'Retirar composición',
  enviar: 'Remitir a Dirección de Área',
  aprobar_area: 'Aprobar composición de área',
  devolver: 'Devolver con motivo',
  rechazar: 'Rechazar con motivo',
  consolidar: 'Consolidar',
  aprobar: 'Aprobar institucionalmente',
  publicar: 'Publicar POA',
};

type Action = keyof typeof actions;

@Component({
  imports: [DatePipe, FormsModule, RouterLink, BorradorRecuperado, RevisionExcelPoa, PoaParticipaciones, PoaCambiosParticipacion, PoaModificaciones, PoaDescartes, PoaAlineacion, PoaHistorial],
  templateUrl: './poa-programacion.html',
  styleUrls: ['../plan-detail.css', './poa-programacion.css'],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class PoaProgramacion {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly session = inject(Session);
  private readonly drafts = inject(BorradoresLocales);
  productDraftLocal: BorradorLocal<FichaLocal> | null = null;
  private productDraftTag = '';
  private productRecovered = false;
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  readonly url = computed(() => `/api/v1/poas/${encodeURIComponent(this.params().get('id')!)}`);
  private readonly refresh = signal(0);
  readonly etag = signal('');
  readonly data = signal<Programacion | null>(null);
  readonly organization = signal<Organizacion | null>(null);
  readonly modificaciones = signal<Modificacion[]>([]);
  readonly descartes = signal<Descarte[]>([]);
  readonly modificable = computed(() => ['publicado', 'en_ejecucion'].includes(this.data()?.plan.estado ?? ''));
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
  readonly productosEditables = computed(() => (this.data()?.productos ?? [])
    .filter(producto => ['borrador', 'observado'].includes(producto.estado)));
  readonly area = computed(() => this.organization()?.dependencias.find((d) => d.id === this.data()?.plan.dependenciaId)?.nombre);
  readonly retirable = computed(() => {
    const sesion = this.session.active();
    const datos = this.data();
    if (sesion?.rol !== 'ResponsableArea' || !datos) return;
    const area = datos.plan.multiArea ? sesion.dependenciaId : datos.plan.dependenciaId;
    return datos.composiciones.find(c => c.dependenciaId === area && c.puedeRetirar);
  });
  readonly allowedActions = computed<Action[]>(() => {
    const role = this.session.active()?.rol;
    const detail = this.data();
    const state = detail?.plan.estado;
    if (this.retirable()) return this.retirable()?.estado === 'observada' ? ['enviar','retirar'] : ['retirar'];
    if (detail && ['borrador','formulacion','observado','en_revision'].includes(state ?? '')) {
      const area = detail.plan.multiArea ? this.session.active()?.dependenciaId : detail.plan.dependenciaId;
      const actual = detail.composiciones.find(c => c.dependenciaId === area && ['pendiente','aprobada'].includes(c.estado));
      const disponibles: Action[] = [];
      if (role === 'ResponsableArea' && area && !actual) disponibles.push('enviar');
      if (role === 'DirectorArea' && actual?.estado === 'pendiente') disponibles.push('aprobar_area','devolver','rechazar');
      if (role === 'DirectorPlanificacion') {
        if (detail.composiciones.some(c => c.estado === 'aprobada') && !detail.composiciones.some(c => c.estado === 'pendiente'))
          disponibles.push('consolidar');
      }
      return disponibles;
    }
    if (role === 'MaximaAutoridad' && state === 'consolidado') return ['aprobar', 'devolver', 'rechazar'];
    if (role === 'DirectorPlanificacion' && state === 'aprobado') return ['publicar'];
    return [];
  });

  readonly canAssignArea = computed(() =>
    this.editable() &&
    this.session.active()?.rol !== 'ResponsableArea' &&
    !this.data()?.plan.multiArea &&
    this.data()?.actividades.length === 0,
  );
  private savedAreaId = '';
  private savedActivity = this.emptyActivity();
  areaId = '';
  additionalAreaId = '';
  productAreaId = '';
  productName = '';
  productDescription = '';
  productResponsibleKey = '';
  productEditingId = '';
  reason = '';
  activity = { ...this.savedActivity, meses: [...this.savedActivity.meses] };

  motivos: Record<string, string> = {};
  readonly seleccion = new Set<string>();
  private urlDecision = '';
  /** Motivos, versiones elegidas y área por incorporar. Las fichas tienen su propia copia con revisión. */
  readonly borradorDecision = conservarBorrador({
    nombre: () => this.urlDecision + '/decision',
    enCurso: () => this.busy(),
    leer: () => ({ reason: this.reason, motivos: conTexto(this.motivos), seleccion: [...this.seleccion], additionalAreaId: this.additionalAreaId }),
    restaurar: ({ seleccion, ...previo }) => {
      Object.assign(this, previo);
      for (const version of seleccion) this.seleccion.add(version);
    },
  });

  descartarDecision() {
    this.reason = this.additionalAreaId = '';
    this.motivos = {};
    this.seleccion.clear();
    this.borradorDecision.limpiar();
  }

  readonly draftMessage = signal('');
  private recoveryKey = '';
  private draftTag = '';
  private pendingId = '';

  rememberActivity() {
    if (!this.recoveryKey || !this.editable()) return;
    try {
      if (JSON.stringify(this.activity) === JSON.stringify(this.savedActivity)) {
        this.forgetActivity();
        return;
      }
      this.draftTag ||= this.etag();
      this.pendingId ||= this.activity.id || crypto.randomUUID();
      sessionStorage.setItem(this.recoveryKey, JSON.stringify({
        value:this.activity, tag:this.draftTag, id:this.pendingId,
      }));
      this.draftMessage.set('Cambios locales de actividad pendientes de envío.');
    } catch { this.draftMessage.set('No se pudo conservar la actividad en esta pestaña.'); }
  }

  private recoverActivity() {
    if (!this.recoveryKey || !this.editable()) return;
    try {
      const raw = sessionStorage.getItem(this.recoveryKey);
      if (!raw) return;
      const {value,tag,id} = JSON.parse(raw);
      if (!Array.isArray(value.meses) || value.meses.length !== 12 || !tag || !id) throw Error();
      const original=this.data()?.actividades.find(a=>a.id===value.id);
      if (original) {
        const {responsable,...fields}=original;
        this.savedActivity={...fields,responsableKey:this.responsibleKey(responsable)};
      }
      this.pendingId=id;
      this.activity=value;
      this.draftTag=tag;
      this.draftMessage.set(tag===this.etag() ? 'Actividad recuperada en esta pestaña. No se ha enviado.' :
        'El POA cambió. Compara la propuesta con la versión vigente antes de guardarla.');
    } catch { this.draftMessage.set('No se pudo recuperar la actividad local.'); }
  }

  private forgetActivity() {
    this.draftTag=''; this.pendingId=''; this.draftMessage.set('');
    try { if(this.recoveryKey) sessionStorage.removeItem(this.recoveryKey); }
    catch { this.draftMessage.set('No se pudo eliminar la copia local.'); }
  }

  constructor() {
    let previousUrl = '';
    effect((cleanup) => {
      const url = this.url();
      this.refresh();
      const scope=this.session.draftScope();
      const key=scope ? JSON.stringify(['sisplan.actividad',...scope,this.session.active()?.rol,this.session.active()?.dependenciaId,url]) : '';
      if (url !== previousUrl || this.recoveryKey!==key) {
        this.productDraftLocal = this.drafts.abrir('ficha-producto', url);
        this.productDraftTag = ''; this.productRecovered = false;
        this.recoveryKey=key;
        this.pendingId=''; this.draftTag='';this.draftMessage.set('');
        this.borradorDecision.guardar();
        this.urlDecision = previousUrl = url;
        this.data.set(null);
        this.error.set('');
        this.message.set('');
        this.savedAreaId = this.areaId = '';
        this.additionalAreaId = '';
        this.seleccion.clear();
        this.clearProduct();
        this.reason = '';
        this.motivos = {};
        this.clearActivity();
      }
      this.loading.set(true);
      const request = forkJoin({
        detail: this.http.get<Programacion>(`${url}/programacion`, { observe: 'response' }),
        organization: this.http.get<Organizacion>('/api/v1/organizacion'),
        modificaciones: this.http.get<Modificacion[]>(`${url}/modificaciones`),
        descartes: this.http.get<Descarte[]>(`${url}/descartes`),
      }).subscribe({
        next: ({ detail, organization, modificaciones, descartes }) => {
          this.modificaciones.set(modificaciones);
          this.descartes.set(descartes);
          this.data.set(detail.body);
          this.borradorDecision.recuperar();
          for (const id of Object.keys(this.motivos)) {
            const producto = detail.body?.productos.find(p => p.id === id);
            if (!producto || !this.productActions(producto.estado).includes('observar')) delete this.motivos[id];
          }
          const vigentes = new Set((detail.body?.productos ?? [])
            .filter(producto => producto.estado === 'aprobado_tecnico' && producto.versionId)
            .map(producto => producto.versionId));
          for (const version of this.seleccion) if (!vigentes.has(version)) this.seleccion.delete(version);
          const areaChanged = this.areaId !== this.savedAreaId;
          if (!this.borradorDecision.hayCambios()) this.borradorDecision.limpiar();
          this.savedAreaId = detail.body?.plan.dependenciaId ?? '';
          if (!areaChanged) this.areaId = this.savedAreaId;
          this.organization.set(organization);
          this.etag.set(detail.headers.get('ETag') ?? '');
          this.recoverActivity();
          this.recoverProduct();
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

  puedeEliminar() {
    const detail = this.data();
    return this.session.canFormulatePoa() && !!detail
      && !detail.plan.multiArea
      && ['borrador', 'formulacion'].includes(detail.plan.estado)
      && detail.productos.length === 0 && !this.hasPendingChanges();
  }

  eliminarElemento(tipo: 'productos' | 'actividades', id: string, nombre: string) {
    if (this.busy() || !this.editable()) return;
    if (this.hasPendingChanges()) {
      this.error.set('Guarda o descarta los cambios antes de eliminar.');
      return;
    }
    if (window.confirm(`¿Eliminar «${nombre}» del borrador?`)) {
      this.write(this.http.delete(`${this.url()}/${tipo}/${id}`, this.headers()), 'Elemento eliminado.');
    }
  }

  eliminarBorrador() {
    if (this.busy() || !this.puedeEliminar() || !window.confirm('¿Eliminar este borrador del POA?')) return;
    this.busy.set(true);
    this.error.set('');
    this.http.delete(this.url(), this.headers()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        void this.router.navigate(['/poas']);
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.showError(error);
      },
    });
  }

  canLeave() {
    if (this.busy()) return false;
    return !this.hasPendingChanges() || window.confirm('¿Salir de este POA y descartar los cambios que no tengan copia local?');
  }

  beforeUnload(event: BeforeUnloadEvent) {
    if (this.busy() || this.hasPendingChanges()) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  private hasPendingChanges() {
    return this.areaId !== this.savedAreaId || !!this.productName || !!this.productDescription || !!this.productResponsibleKey ||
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

  readonly canAddArea = computed(() => this.editable() && this.session.active()?.rol !== 'ResponsableArea' &&
    !!this.data()?.plan.dependenciaId && ['borrador', 'formulacion'].includes(this.data()?.plan.estado ?? ''));

  readonly availableAreas = computed(() => {
    const enrolled = new Set(this.data()?.areasFormulacion?.map(area => area.id));
    return this.organization()?.dependencias.filter(area => area.activa && area.id !== this.data()?.plan.dependenciaId && !enrolled.has(area.id)) ?? [];
  });

  addArea() {
    if (!this.canAddArea() || this.busy() || !this.availableAreas().some(area => area.id === this.additionalAreaId)) return;
    this.write(this.http.put(`${this.url()}/areas/${encodeURIComponent(this.additionalAreaId)}`, {}, this.headers()),
      'Área incorporada al expediente.', () => { this.additionalAreaId = ''; });
  }

  membersOf(area?: string | null) {
    const detail = this.data();
    if (!area || !detail?.plan.multiArea) return detail?.responsables ?? [];
    return detail.areasFormulacion?.find(item => item.id === area)?.responsables ?? [];
  }

  areaName(id: string) {
    return this.organization()?.dependencias.find(area => area.id === id)?.nombre ?? 'Dependencia asignada';
  }

  activityMembers() {
    return this.membersOf(this.data()?.productos.find(item => item.id === this.activity.productoId)?.dependenciaId);
  }

  editProduct(producto: Producto) {
    if ((this.productName || this.productDescription || this.productResponsibleKey) &&
      this.productEditingId !== producto.id && !window.confirm('¿Descartar la ficha pendiente y abrir este producto?')) return;
    this.discardProduct();
    this.productEditingId = producto.id;
    this.productName = producto.nombre;
    this.productDescription = producto.descripcion ?? '';
    this.productAreaId = producto.dependenciaId ?? '';
    this.productResponsibleKey = producto.responsablePrincipal ? this.responsibleKey(producto.responsablePrincipal) : '';
  }

  clearProduct() {
    this.productEditingId = this.productName = this.productDescription = this.productResponsibleKey = this.productAreaId = '';
  }

  rememberProduct(incierto = false) {
    if (!this.editable()) return;
    this.productDraftTag ||= this.etag();
    this.productDraftLocal?.guardar({ id: this.productEditingId, nombre: this.productName,
      descripcion: this.productDescription, responsable: this.productResponsibleKey, area: this.productAreaId }, this.productDraftTag, incierto);
  }

  private recoverProduct() {
    if (this.productRecovered || !this.session.canFormulatePoa()) return;
    this.productRecovered = true;
    const local = this.productDraftLocal?.leer((v): v is FichaLocal => {
      if (!v || typeof v !== 'object') return false;
      const p = v as Partial<FichaLocal>;
      return [p.id, p.nombre, p.descripcion, p.responsable].every(value => typeof value === 'string') &&
        (p.area === undefined || typeof p.area === 'string');
    });
    if (!local) return;
    this.productEditingId = local.valor.id; this.productName = local.valor.nombre;
    this.productDescription = local.valor.descripcion; this.productResponsibleKey = local.valor.responsable;
    this.productAreaId = local.valor.area || this.data()?.productos.find(p => p.id === this.productEditingId)?.dependenciaId || '';
    this.productDraftTag = local.base;
    if (local.base !== this.etag()) this.productDraftLocal!.mensaje.set('El POA cambió. La ficha local se conserva; compárala con el expediente antes de guardarla.');
  }

  discardProduct() { this.productDraftLocal?.eliminar(); this.productDraftTag = ''; this.clearProduct(); }

  saveProduct() {
    if (!this.editable() || this.busy() || !this.productName.trim()) return;
    if (this.productEditingId && !this.productosEditables().some(p => p.id === this.productEditingId)) {
      this.error.set('La ficha local se conserva, pero el producto ya no está en una etapa editable.'); return;
    }
    if (this.productDraftTag && this.productDraftTag !== this.etag() &&
      !window.confirm('El POA cambió. Comprueba que esta ficha no se haya guardado ya. ¿Guardar la propuesta sobre la revisión actual?')) return;
    const responsable = this.membersOf(this.productAreaId).find((item) => this.responsibleKey(item) === this.productResponsibleKey);
    if (this.productResponsibleKey && !responsable) return;
    const ficha = { nombre: this.productName, descripcion: this.productDescription, responsablePrincipal: responsable ?? null,
      ...(this.productAreaId ? { dependenciaId: this.productAreaId } : {}) };
    const url = `${this.url()}/productos`;
    this.rememberProduct(true);
    const request = this.productEditingId
      ? this.http.put(`${url}/${this.productEditingId}`, ficha, this.headers())
      : this.http.post(url, ficha, this.headers());
    this.write(request, 'Ficha del producto guardada.', () => this.discardProduct(), e => this.rememberProduct(e.status === 0 || e.status >= 500));
  }

  editActivity({ responsable, ...activity }: Actividad) {
    if (JSON.stringify(this.activity) !== JSON.stringify(this.savedActivity) &&
        !window.confirm('¿Descartar los cambios de la actividad y abrir otra?')) return;
    this.forgetActivity();
    this.savedActivity = { ...activity, responsableKey: this.responsibleKey(responsable) };
    this.activity = { ...this.savedActivity, meses: [...this.savedActivity.meses] };
  }

  discardActivity() { this.forgetActivity(); this.clearActivity(); }

  clearActivity() {
    this.savedActivity = this.emptyActivity();
    this.activity = { ...this.savedActivity, meses: [...this.savedActivity.meses] };
  }

  saveActivity() {
    if (!this.editable() || this.busy()) return;
    if(this.draftTag && this.draftTag!==this.etag() &&
        !window.confirm('El POA cambió. ¿Aplicar esta propuesta sobre la versión actual?')) return;
    const { id, responsableKey, ...values } = this.activity;
    const origin = id ? this.data()?.actividades.find(item => item.id === id)?.productoId : values.productoId;
    if (!origin || !this.productosEditables().some(product => product.id === origin) ||
        !this.productosEditables().some(product => product.id === values.productoId)) {
      this.error.set('Solo se pueden programar actividades en productos en borrador u observados.');
      return;
    }
    const responsable = this.activityMembers().find((item) => this.responsibleKey(item) === responsableKey);
    if (!responsable) return;
    this.write(
      this.http.put(
        `${this.url()}/actividades/${id || this.pendingId || crypto.randomUUID()}`,
        { ...values, meses: values.meses.map(v => v?.trim().replace(',', '.') || null), meta: values.meta.trim().replace(',', '.'), responsable },
        this.headers(),
      ),
      'Actividad guardada.',
      () => this.discardActivity(),
    );
  }

  readonly puedeDecidirParticipacion = computed(() => this.session.active()?.rol === 'DirectorArea');

  actividadesDe(productoId: string) {
    return (this.data()?.actividades ?? []).filter((a) => a.productoId === productoId).map(({ id, nombre }) => ({ id, nombre }));
  }

  participacionCambiada(mensaje: string) {
    this.message.set(mensaje);
    this.reload();
  }

  readonly composicionLabels: Record<string, string> = {
    pendiente: 'Pendiente de Dirección de Área', aprobada: 'Aprobada por Dirección de Área',
    retirada: 'Retirada por el solicitante', observada: 'Observada', rechazada: 'Rechazada', publicada: 'Publicada',
  };
  readonly estadoEnComposicion = computed(() => {
    const result = new Map<string, string>();
    for (const entry of this.data()?.composiciones ?? []) {
      if (entry.poaVersion) {
        result.set(entry.versionId, 'Publicado en el POA');
      } else if (['pendiente', 'aprobada'].includes(entry.estado) && !result.has(entry.versionId)) {
        result.set(entry.versionId, 'Seleccionado para consolidación');
      }
    }
    return result;
  });
  productActions(state: string, puedeRetirar = false): string[] {
    if (!['borrador','formulacion','observado'].includes(this.data()?.plan.estado ?? '')) return [];
    const role = this.session.active()?.rol;
    const retirada = puedeRetirar && ['en_revision_area','en_revision_tecnica','observado'].includes(state) && ['ResponsableArea','AnalistaPlanificacion','Planificador'].includes(role ?? '') ? ['retirar'] : [];
    if ((state === 'borrador' || state === 'observado') && ['ResponsableArea','AnalistaPlanificacion','Planificador'].includes(role ?? '')) return ['remitir', ...retirada];
    if (retirada.length) return retirada;
    if (state === 'en_revision_area' && role === 'DirectorArea') return ['elevar','observar','rechazar'];
    if (state === 'en_revision_tecnica' && role === 'DirectorPlanificacion') return ['aprobar_tecnico','observar','rechazar'];
    return [];
  }
  readonly productLabels: Record<string,string> = {remitir:'Remitir a Área',retirar:'Retirar solicitud',elevar:'Elevar a Planificación',aprobar_tecnico:'Aprobar versión técnica',observar:'Observar',rechazar:'Rechazar',borrador:'Borrador',observado:'Observado',rechazado:'Rechazado',en_revision_area:'En revisión de Área',en_revision_tecnica:'En revisión técnica',aprobado_tecnico:'Aprobado técnicamente',descartado:'Descartado'};
  productTransition(id:string, accion:string, motivo = this.motivos[id] ?? '') {
    if (this.busy()) return;
    if (accion === 'retirar') {
      const producto = this.data()?.productos.find(p => p.id === id);
      if (!producto || !this.productActions(producto.estado, producto.puedeRetirar).includes('retirar') ||
          !window.confirm('¿Retirar esta solicitud de aprobación? El producto volverá a borrador y conservará su historial.')) return;
    }
    this.write(this.http.post(`${this.url()}/productos/${id}/transiciones`,{accion,motivo},this.headers()), accion === 'retirar' ? 'Solicitud retirada. El producto vuelve a borrador.' : 'Decisión registrada.', () => { delete this.motivos[id]; });
  }

  transition(action: Action) {
    if (!this.allowedActions().includes(action) || this.busy()) return;
    if (action === 'retirar') {
      const solicitud = this.retirable();
      const efecto = this.data()?.plan.estado === 'consolidado' ? ' El POA volverá a formulación y deberá consolidarse de nuevo.' : '';
      if (!solicitud || !window.confirm(`¿Retirar toda la composición de ${solicitud.area}? Se conservarán las versiones técnicas y el historial.${efecto}`)) return;
      this.write(this.http.post(`${this.url()}/transiciones`, {
        accion: action, composicionId: solicitud.composicionId,
      }, this.headers()), 'Composición retirada. Puedes seleccionar las versiones y volver a enviarlas.', () => this.seleccion.clear());
      return;
    }
    this.write(
      this.http.post(`${this.url()}/transiciones`, { accion: action, dependenciaId: this.data()?.plan.multiArea && action !== 'consolidar' ? this.session.active()?.dependenciaId : null, motivo: ['devolver','rechazar'].includes(action) ? this.reason : null, versiones: action === 'enviar' ? [...this.seleccion] : null }, this.headers()),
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
    return { id: '', productoId: '', nombre: '', meta: '', unidad: '', regla: '', inicio: '', fin: '', indicadorOperativo: null as string | null, medioVerificacion: null as string | null, tareas: null as string | null, meses: Array<string | null>(12).fill(null), responsableKey: '' };
  }

  private write(request: Observable<unknown>, message: string, done?: () => void, failed?: (e: HttpErrorResponse) => void) {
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
        failed?.(error);
        this.showError(error);
      },
    });
  }

  private readonly destroyRef = inject(DestroyRef);

  private showError(error: HttpErrorResponse) {
    const fields = error.error?.errors as Record<string, string[]> | undefined;
    this.error.set(Object.values(fields ?? {}).flat().join(' ') || error.error?.title || 'No pudimos completar la operación.');
  }
}
