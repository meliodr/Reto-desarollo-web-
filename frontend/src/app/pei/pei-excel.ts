import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Subscription, takeUntil } from 'rxjs';
import { BorradorLocal, BorradoresLocales } from '../auth/borradores-locales';
import { Session } from '../auth/session';

interface Item {
  fila: number;
  eje: string;
  codigo: string;
  nombre: string;
  resultado: string;
  indicador: string;
  linea: string;
}
interface Revision {
  id: string;
  confirmada: boolean;
  revision: { objetivos: Item[]; incidencias: { fila: number; campo: string; causa: string }[] };
}
@Component({
  selector: 'app-pei-excel',
  imports: [FormsModule],
  template: `<section class="panel form-section">
    <h2>Cargar matriz estratégica Excel</h2>
    <p>
      Revisa todas las filas antes de incorporarlas al borrador. La aprobación ordinaria sigue
      pendiente.
    </p>
    <label
      >Matriz PEI (.xlsx)
      <input type="file" accept=".xlsx" [disabled]="busy()" (change)="upload($event)"
    /></label>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
    @if (data(); as r) {
      @if (r.confirmada) {
        <p role="status">Matriz incorporada al borrador.</p>
      } @else {
        <p>
          Archivo original: {{ r.revision.objetivos.length }} objetivos · Incidencias de origen:
          {{ r.revision.incidencias.length }}
        </p>
        @if (local?.mensaje(); as mensaje) {
          <p role="status">{{ mensaje }}</p>
        }
        @for (i of r.revision.incidencias; track $index) {
          <p>Fila {{ i.fila }} · {{ i.campo }}: {{ i.causa }}</p>
        }
        @for (o of items; track o.fila) {
          <details>
            <summary>Fila {{ o.fila }} · {{ o.eje }} / {{ o.codigo }}</summary>
            <fieldset (input)="recordar()" [disabled]="busy()">
              <label>Eje<input [(ngModel)]="o.eje" /></label>
              <label>Código<input [(ngModel)]="o.codigo" /></label>
              <label>Objetivo<textarea [(ngModel)]="o.nombre"></textarea></label>
              <label>Resultado esperado<textarea [(ngModel)]="o.resultado"></textarea></label>
              <label>Indicador<textarea [(ngModel)]="o.indicador"></textarea></label>
              <label>Línea de acción<textarea [(ngModel)]="o.linea"></textarea></label>
            </fieldset>
          </details>
        }
        <button type="button" [disabled]="busy()" (click)="confirm(r)">
          Confirmar todas las filas
        </button>
      }
    }
  </section>`,
})
export class PeiExcel {
  readonly peiId = input.required<string>();
  readonly data = signal<Revision | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly drafts = inject(BorradoresLocales);
  private request?: Subscription;
  local: BorradorLocal<Item[]> | null = null;
  items: Item[] = [];

  constructor() {
    effect((cleanup) => {
      this.session.active();
      this.data.set(null);
      this.local = null;
      this.items = [];
      this.error.set('');
      this.busy.set(true);
      this.request = this.http
        .get<Revision | null>(this.url())
        .pipe(takeUntil(this.session.contextChanged))
        .subscribe({
          next: (r) => {
            if (r) this.show(r);
            this.busy.set(false);
          },
          error: () => {
            this.error.set('No se pudo consultar la revisión.');
            this.busy.set(false);
          },
        });
      cleanup(() => this.request?.unsubscribe());
    });
  }

  private url() {
    return `/api/v1/peis/${this.peiId()}/excel`;
  }

  private show(r: Revision) {
    this.data.set(r);
    const local = this.drafts.abrir<Item[]>('excel-pei', `${this.url()}/${r.id}`);
    if (r.confirmada) {
      local.eliminar();
      this.local = null;
      this.items = [];
      return;
    }
    this.local = local;
    const filas = r.revision.objetivos;
    const copia = local.leer(
      (v): v is Item[] =>
        Array.isArray(v) &&
        v.length === filas.length &&
        v.every(
          (o, n) =>
            o?.fila === filas[n].fila &&
            ['eje', 'codigo', 'nombre', 'resultado', 'indicador', 'linea'].every(
              (campo) => typeof o[campo] === 'string',
            ),
        ),
    );
    this.items = copia?.valor ?? filas.map((o) => ({ ...o }));
  }

  recordar(incierto = false) {
    this.local?.guardar(this.items, '', incierto);
  }

  upload(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    if (file.size > 3000000) {
      this.error.set('El límite por archivo es 3 MB.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.request = this.http
      .post<Revision>(this.url(), file, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      })
      .pipe(takeUntil(this.session.contextChanged))
      .subscribe({
        next: (r) => {
          this.show(r);
          this.busy.set(false);
        },
        error: (e) => this.fail(e),
      });
  }

  confirm(r: Revision) {
    if (this.busy() || r.confirmada || this.data() !== r) return;
    this.busy.set(true);
    this.error.set('');
    this.recordar(true);
    this.request = this.http
      .post(`${this.url()}/${r.id}/confirmar`, { objetivos: this.items })
      .pipe(takeUntil(this.session.contextChanged))
      .subscribe({
        next: () => {
          this.show({ ...r, confirmada: true });
          this.busy.set(false);
        },
        error: (e) => {
          this.recordar(e.status === 0 || e.status >= 500);
          this.fail(e);
        },
      });
  }

  private fail(e: HttpErrorResponse) {
    const detalles = Object.entries(e.error?.errors ?? {}).map(([campo, mensajes]) =>
      [campo, ...(Array.isArray(mensajes) ? mensajes : [mensajes])].join(' · '),
    );
    this.error.set(
      detalles.join(' ') ||
        e.error?.title ||
        (e.status === 0 || e.status >= 500
          ? 'No se pudo confirmar la operación. Vuelve a consultar la matriz antes de reintentar.'
          : 'No se pudo guardar.'),
    );
    this.busy.set(false);
  }
}
