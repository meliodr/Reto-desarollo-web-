import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';

interface Aporte {
  id: string;
  periodo: string;
  valor: number;
  resultado: string;
  evidencias: { referencia: string; estado: string; observacion: string | null }[];
}
interface Asignacion {
  poaId: string;
  actividadId: string;
  anio: number;
  producto: string;
  nombre: string;
  unidad: string;
  puedeAvanzar: boolean;
  puedeEvidenciar: boolean;
  responsabilidad: string | null;
  avances: Aporte[];
}

@Component({
  selector: 'app-mis-actividades',
  template: `
    <h1>Mis actividades</h1>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
      <button (click)="cargar()" [disabled]="busy()">Actualizar</button>
    }
    @if (aviso()) {
      <p role="status">{{ aviso() }}</p>
    }
    @for (a of actividades(); track a.actividadId) {
      <section class="panel">
        <h2>{{ a.nombre }}</h2>
        <p>{{ a.producto }} · POA {{ a.anio }}</p>
        @if (a.responsabilidad) { <p>Responsabilidad: {{ a.responsabilidad }}</p> }
        @if (a.puedeAvanzar) {
          <form #avance (submit)="$event.preventDefault(); guardar(a, avance)">
            <fieldset [disabled]="busy()">
              <legend>Registrar avance</legend>
              <label
                >Mes
                <input
                  required
                  type="month"
                  name="mes"
                  [min]="a.anio + '-01'"
                  [max]="a.anio + '-12'"
              /></label>
              <label
                >Valor ({{ a.unidad }})
                <input name="valor" required type="number" min="0" step="0.0001"
              /></label>
              <label
                >Resultado <textarea name="resultado" required maxlength="2000"></textarea>
              </label>
              <label
                >Explicación de desviaciones
                <textarea name="desviacion" maxlength="2000"></textarea>
              </label>
              <button type="submit">Registrar avance</button>
            </fieldset>
          </form>
        }
        @for (x of a.avances; track x.id) {
          <article>
            <h3>{{ x.periodo }} · {{ x.valor }} {{ a.unidad }}</h3>
            <p>{{ x.resultado }}</p>
            @for (e of x.evidencias; track $index) {
              <p>{{ e.referencia }} · {{ e.estado }} {{ e.observacion }}</p>
            }
            @if (a.puedeEvidenciar) {
              <form #soporte (submit)="$event.preventDefault(); guardar(a, soporte, x.id)">
                <fieldset [disabled]="busy()">
                  <legend>Vincular evidencia</legend>
                  <label
                    >Tipo
                    <select name="tipo">
                      <option value="acta">Acta</option>
                      <option value="contrato">Contrato</option>
                      <option value="url">Enlace</option>
                      <option value="pdf">PDF</option>
                      <option value="imagen">Imagen</option>
                      <option value="excel">Excel</option>
                    </select></label
                  >
                  <label>Referencia <input name="referencia" required maxlength="2048" /></label>
                  <button type="submit">Guardar referencia</button>
                </fieldset>
              </form>
            }
          </article>
        }
      </section>
    } @empty {
      @if (!busy() && !error()) {
        <p>No tienes actividades asignadas en esta institución.</p>
      }
    }
  `,
})
export class MisActividades {
  private http = inject(HttpClient);
  private destroy = inject(DestroyRef);
  readonly actividades = signal<Asignacion[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly aviso = signal('');
  constructor() {
    this.cargar();
  }
  cargar() {
    this.busy.set(true);
    this.error.set('');
    this.http
      .get<Asignacion[]>('/api/v1/mis-actividades')
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (rows) => this.actividades.set(rows),
        error: () => {
          this.actividades.set([]);
          this.error.set('No se pudieron consultar las asignaciones.');
        },
      });
  }
  guardar(a: Asignacion, form: HTMLFormElement, ejecucionId?: string) {
    if (this.busy() || !form.reportValidity()) return;
    const values = new FormData(form);
    const payload = ejecucionId
      ? { ejecucionId, tipo: values.get('tipo'), referencia: values.get('referencia') }
      : {
          actividadId: a.actividadId,
          periodo: values.get('mes') + '-01',
          valor: Number(values.get('valor')),
          resultado: values.get('resultado'),
          desviacion: values.get('desviacion'),
        };
    this.busy.set(true);
    this.error.set('');
    this.aviso.set('');
    this.http
      .post(`/api/v1/poas/${a.poaId}/ejecucion/${ejecucionId ? 'evidencias' : 'avances'}`, payload)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          form.reset();
          this.aviso.set('Aporte registrado.');
          this.cargar();
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(
            e.status === 422
              ? e.error?.title || 'Revisa el aporte.'
              : 'No se confirmó el aporte. Revisa permisos, período y registros existentes.',
          );
        },
      });
  }
}
