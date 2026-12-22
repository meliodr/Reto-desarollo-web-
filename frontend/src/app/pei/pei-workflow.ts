import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Session } from '../auth/session';
import { Pei, VersionedPei } from './pei-api';
import { PeiAction, PeiWorkflowApi } from './pei-workflow-api';

const actionLabels: Record<PeiAction, string> = {
  enviar: 'Enviar a revisión',
  aprobar: 'Aprobar PEI',
  revisar: 'Completar revisión técnica',
  validar_comite: 'Validar en comité',
  corregir: 'Marcar como corregido',
  devolver: 'Observar PEI',
  publicar: 'Publicar PEI',
  rechazar: 'Rechazar cambio estratégico',
  retirar: 'Retirar solicitud',
};

const successMessages: Record<PeiAction, string> = {
  enviar: 'PEI enviado a revisión.',
  aprobar: 'PEI aprobado.',
  revisar: 'Revisión técnica registrada.',
  validar_comite: 'Validación del comité registrada.',
  corregir: 'Corrección registrada.',
  devolver: 'PEI observado.',
  publicar: 'PEI publicado. La versión oficial está disponible para consulta.',
  rechazar: 'Cambio estratégico rechazado. Sigue vigente la versión oficial anterior.',
  retirar: 'Solicitud retirada. El PEI vuelve a borrador.',
};

export const needsReason = (action: PeiAction | null) => action === 'devolver' || action === 'rechazar';

@Component({
  selector: 'app-pei-workflow',
  templateUrl: './pei-workflow.html',
  styleUrl: './pei-workflow.css',
})
export class PeiWorkflow {
  private readonly api = inject(PeiWorkflowApi);
  readonly session = inject(Session);
  private readonly destroyRef = inject(DestroyRef);
  readonly pei = input.required<Pei>();
  readonly etag = input.required<string | null>();
  readonly dirty = input(false);
  readonly changed = output<VersionedPei>();
  readonly pendingChange = output<boolean>();
  readonly refresh = output<void>();
  readonly loading = signal(true);
  readonly pending = signal(false);
  readonly actions = signal<PeiAction[]>([]);
  readonly actionsError = signal('');
  readonly transitionError = signal('');
  readonly requiresRefresh = signal(false);
  readonly notice = signal('');
  readonly confirmAction = signal<PeiAction | null>(null);
  readonly reason = signal('');
  readonly returnReason = signal<string | null>(null);
  readonly pendingDigemaps = signal<number | null>(null);
  readonly actionLabels = actionLabels;
  readonly needsReason = needsReason;

  constructor() {
    effect((cleanup) => {
      const plan = this.pei();
      this.returnReason.set(null);
      this.pendingDigemaps.set(null);
      if (!(this.session.canRead() || this.session.canPlan()) || plan.estado === 'publicado' || plan.estado === 'rechazado') {
        this.actions.set([]);
        this.loading.set(false);
        return;
      }
      this.loading.set(true);
      this.actions.set([]);
      this.actionsError.set('');
      const request = this.api.actions(plan.versionId).subscribe({
        next: (response) => {
          this.actions.set(response.acciones);
          this.returnReason.set(response.motivoDevolucion ?? null);
          this.pendingDigemaps.set(response.indicadoresDigemapsPendientes ?? null);
          this.loading.set(false);
        },
        error: () => {
          this.actionsError.set('No pudimos consultar las acciones del PEI.');
          this.loading.set(false);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  select(action: PeiAction) {
    if (this.dirty() || this.pending() || !this.actions().includes(action)) return;
    if (action === 'devolver' || action === 'rechazar' || action === 'publicar' || action === 'retirar') {
      this.reason.set('');
      this.confirmAction.set(action);
    } else {
      this.transition(action);
    }
  }

  transition(action: PeiAction) {
    const etag = this.etag();
    if (
      !(this.session.canRead() || this.session.canPlan()) ||
      !etag ||
      this.dirty() ||
      this.pending() ||
      this.requiresRefresh() ||
      !this.actions().includes(action)
    )
      return;
    const reason = this.reason().trim();
    if (needsReason(action) && (!reason || reason.length > 4000)) return;

    this.pending.set(true);
    this.pendingChange.emit(true);
    this.notice.set('');
    this.transitionError.set('');
    this.api
      .transition(this.pei().versionId, action, etag, needsReason(action) ? reason : undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (value) => {
          this.changed.emit(value);
          this.confirmAction.set(null);
          this.reason.set('');
          this.notice.set(successMessages[action]);
          this.finish();
        },
        error: (error: HttpErrorResponse) => {
          this.requiresRefresh.set(
            error.status === 412 ||
              error.status === 428 ||
              error.status === 0 ||
              error.status >= 500,
          );
          this.transitionError.set(
            error.status === 412 || error.status === 428
              ? 'El PEI cambió en otra sesión. Actualiza el registro antes de intentarlo de nuevo.'
              : error.status === 0 || error.status >= 500
                ? 'El resultado quedó sin confirmar. Actualiza el PEI para consultar su estado.'
                : error.error?.detail ||
                  error.error?.title ||
                  'No se pudo actualizar el estado del PEI.',
          );
          this.finish();
        },
      });
  }

  private finish() {
    this.pending.set(false);
    this.pendingChange.emit(false);
  }
}
