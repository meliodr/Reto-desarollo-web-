import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, Observable } from 'rxjs';
import { Session } from '../auth/session';
import { poaStateLabels, tieneSeguimientoPoa } from './poa-state';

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
}

export interface Programacion {
  plan: {
    anio: number;
    estado: string;
    revision: number;
    inicio: string;
    fin: string;
    dependenciaId: string | null;
    presupuestoReferencia: string | null;
  };
  productos: { id: string; nombre: string }[];
  actividades: Actividad[];
  responsables: Responsable[];
  actividadesAsignadas: string[];
  historial: { revision: number; accion: string; estadoNuevo: string; motivo: string | null }[];
}

interface Avance {
  id: string;
  actividadId: string;
  fecha: string;
  cantidad: string;
  evidenciaUrl: string | null;
  estado: 'pendiente' | 'observado' | 'validado';
  corrigeAvanceId: string | null;
  motivo: string | null;
}

export interface SeguimientoActividad {
  actividadId: string;
  ejecutado: string | null;
  cumplimiento: string | null;
  estado: 'calculado' | 'pendiente' | 'sin_base' | 'metodo_pendiente';
}

interface Organizacion {
  unidadesMedida: { codigo: string; nombre: string }[];
  dependencias: { id: string; nombre: string; activa: boolean }[];
}

const nextSteps: Record<string, string> = {
  borrador: 'Programa las actividades y envía el POA a revisión de área.',
  formulacion: 'Programa las actividades y envía el POA a revisión de área.',
  observado: 'Revisa el motivo de la devolución, corrige la programación y vuelve a enviarla.',
  en_revision: 'Pendiente de aprobación del Director de Área.',
  aprobado_area: 'Pendiente de consolidación del Director de Planificación.',
  consolidado: 'Pendiente de aprobación de la Máxima Autoridad.',
  aprobado: 'Pendiente de publicación por el Director de Planificación.',
};

const actions = {
  enviar: 'Enviar a revisión de área',
  aprobar_area: 'Aprobar en el área',
  devolver: 'Devolver con motivo',
  rechazar: 'Rechazar con motivo',
  consolidar: 'Consolidar',
  aprobar: 'Aprobar institucionalmente',
  publicar: 'Publicar POA',
};

type Action = keyof typeof actions;

@Component({
  imports: [FormsModule, RouterLink],
  templateUrl: './poa-programacion.html',
  styleUrl: '../plan-detail.css',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class PoaProgramacion {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly url = computed(() => `/api/v1/poas/${encodeURIComponent(this.params().get('id')!)}`);
  private readonly refresh = signal(0);
  private readonly etag = signal('');
  readonly data = signal<Programacion | null>(null);
  readonly avances = signal<Avance[]>([]);
  readonly seguimiento = signal(new Map<string, SeguimientoActividad>());
  readonly avancesPorActividad = computed(() => {
    const grouped = new Map<string, Avance[]>();
    for (const entry of this.avances()) {
      const rows = grouped.get(entry.actividadId) ?? [];
      rows.push(entry);
      grouped.set(entry.actividadId, rows);
    }
    return grouped;
  });
  readonly puedeRevisar = computed(() => this.session.active()?.rol === 'DirectorArea' &&
    ['publicado', 'en_ejecucion'].includes(this.data()?.plan.estado ?? ''));
  motivos: Record<string, string> = {};

  revisarAvance(entry: Avance, estado: 'observado' | 'validado') {
    const key = entry.actividadId + '/' + entry.id;
    const motivo = this.motivos[key]?.trim() || null;
    if (!this.puedeRevisar() || this.busy() || entry.estado !== 'pendiente' || (estado === 'observado' && !motivo)) return;
    this.write(
      this.http.put(`${this.url()}/actividades/${entry.actividadId}/avances/${entry.id}/revision`, { estado, motivo }),
      estado === 'validado' ? 'Avance validado.' : 'Avance devuelto con observación.',
      () => { delete this.motivos[key]; },
    );
  }

  readonly organization = signal<Organizacion | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly labels = poaStateLabels;
  readonly tieneSeguimiento = tieneSeguimientoPoa;
  readonly actionLabels = actions;
  readonly nextSteps = nextSteps;
  readonly editable = computed(() =>
    this.session.canFormulatePoa() && ['borrador', 'formulacion', 'observado'].includes(this.data()?.plan.estado ?? ''),
  );
  readonly area = computed(() => this.organization()?.dependencias.find((d) => d.id === this.data()?.plan.dependenciaId)?.nombre);
  readonly allowedActions = computed<Action[]>(() => {
    const role = this.session.active()?.rol;
    const state = this.data()?.plan.estado;
    if (this.editable()) return ['enviar'];
    if (role === 'DirectorArea' && state === 'en_revision') return ['aprobar_area', 'devolver', 'rechazar'];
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
  avance = { actividadId: '', fecha: '', cantidad: '', evidenciaUrl: '' };
  correccion: Avance | null = null;
  private readonly fechaAvance = viewChild<ElementRef<HTMLInputElement>>('fechaAvance');
  readonly avancesCorregidos = computed(() => new Set(this.avances()
    .filter((entry) => entry.corrigeAvanceId)
    .map((entry) => entry.actividadId + '/' + entry.corrigeAvanceId)));
  readonly asignadas = computed(() => new Set(this.data()?.actividadesAsignadas ?? []));
  private avanceId = '';
  readonly misActividades = computed(() => {
    const detail = this.data();
    return detail?.actividades.filter((a) => this.asignadas().has(a.id)) ?? [];
  });

  corregirAvance(entry: Avance) {
    if (this.correccion?.id === entry.id && this.correccion.actividadId === entry.actividadId) {
      this.fechaAvance()?.nativeElement.focus();
      return;
    }
    if (this.avance.actividadId &&
        !window.confirm('¿Descartar los datos del avance que estás editando?')) return;
    this.clearAvance();
    this.correccion = entry;
    this.avance = {
      actividadId: entry.actividadId, fecha: entry.fecha, cantidad: entry.cantidad,
      evidenciaUrl: entry.evidenciaUrl ?? '',
    };
    this.fechaAvance()?.nativeElement.focus();
  }

  clearAvance() {
    this.correccion = null;
    this.avance = { actividadId: '', fecha: '', cantidad: '', evidenciaUrl: '' };
    this.avanceId = '';
  }

  saveAvance() {
    const { actividadId, fecha, cantidad } = this.avance;
    if (this.busy() || !this.misActividades().some((a) => a.id === actividadId)) return;
    this.avanceId ||= crypto.randomUUID();
    this.write(
      this.http.put(`${this.url()}/actividades/${actividadId}/avances/${this.avanceId}`, {
        fecha, cantidad: cantidad.trim().replace(',', '.'),
        evidenciaUrl: this.avance.evidenciaUrl.trim() || null, corrigeAvanceId: this.correccion?.id ?? null,
      }),
      this.correccion ? 'Corrección enviada a revisión.' : 'Avance registrado.',
      () => this.clearAvance(),
    );
  }

  private savedAreaId = '';
  private savedActivity = this.emptyActivity();
  areaId = '';
  productName = '';
  reason = '';
  activity = { ...this.savedActivity };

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
        this.clearAvance();
        this.motivos = {};
        this.clearActivity();
      }
      this.loading.set(true);
      const request = forkJoin({
        avances: this.http.get<Avance[]>(`${url}/avances`),
        seguimiento: this.http.get<SeguimientoActividad[]>(`${url}/seguimiento`),
        detail: this.http.get<Programacion>(`${url}/programacion`, { observe: 'response' }),
        organization: this.http.get<Organizacion>('/api/v1/organizacion'),
      }).subscribe({
        next: ({ detail, organization, avances, seguimiento }) => {
          this.seguimiento.set(new Map(seguimiento.map((item) => [item.actividadId, item])));
          this.avances.set(avances);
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
    return Object.values(this.motivos).some((m) => !!m) || !!this.avance.evidenciaUrl || !!this.avance.actividadId || !!this.avance.cantidad || !!this.avance.fecha || this.areaId !== this.savedAreaId || !!this.productName || !!this.reason ||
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
    this.activity = { ...this.savedActivity };
  }

  clearActivity() {
    this.savedActivity = this.emptyActivity();
    this.activity = { ...this.savedActivity };
  }

  saveActivity() {
    if (!this.editable() || this.busy()) return;
    const { id, responsableKey, ...values } = this.activity;
    const responsable = this.data()?.responsables.find((item) => this.responsibleKey(item) === responsableKey);
    if (!responsable) return;
    this.write(
      this.http.put(
        `${this.url()}/actividades/${id || crypto.randomUUID()}`,
        { ...values, meta: values.meta.trim().replace(',', '.'), responsable },
        this.headers(),
      ),
      'Actividad guardada.',
      () => this.clearActivity(),
    );
  }

  transition(action: Action) {
    if (!this.allowedActions().includes(action) || this.busy()) return;
    this.write(
      this.http.post(`${this.url()}/transiciones`, { accion: action, motivo: this.reason || null }, this.headers()),
      'Estado actualizado.',
      () => (this.reason = ''),
    );
  }

  private headers() {
    return { headers: { 'If-Match': this.etag() } };
  }

  responsibleKey(responsible: Responsable) {
    return JSON.stringify([responsible.emisor, responsible.sujeto]);
  }

  private emptyActivity() {
    return { id: '', productoId: '', nombre: '', meta: '', unidad: '', inicio: '', fin: '', responsableKey: '' };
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
