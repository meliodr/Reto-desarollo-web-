import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, takeUntil } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BorradoresLocales, BorradorLocal } from '../auth/borradores-locales';
import { Session } from '../auth/session';

interface Plan {
  plan: { anio: number; estado: string };
  productos: { id: string; nombre: string; estado: string; versionId: string | null }[];
  composiciones: { versionId: string; estado: string }[];
}
interface Expediente {
  id: string;
  poa_id: string;
  producto: string;
  estado: string;
  anio_destino: number;
  fecha: string;
  sujeto: string;
  solicitud: Record<string, string>;
  decisiones: { estado: string; fecha: string; motivo: string; sujeto: string }[];
}
interface Propuesta {
  productoId: string;
  periodo: string;
  [campo: string]: string;
}
@Component({
  imports: [RouterLink, FormsModule],
  template: `
    <a routerLink="/poas">Volver a los POA</a>
    <h1>Continuidad entre años</h1>
    @if (error()) {
      <p role="alert" class="notice notice-error">{{ error() }}</p>
    }
    @if (mensaje()) {
      <p role="status">{{ mensaje() }}</p>
    }
    @if (datos(); as d) {
      <a [routerLink]="['/poas', id]">Programar el POA {{ d.plan.anio }}</a>
      @if (
        rol === 'ResponsableArea' &&
        (oficiales().length || propuesta.productoId || local?.mensaje())
      ) {
        <form class="panel" (submit)="enviar($event)">
          <h2>Solicitar continuidad para {{ d.plan.anio + 1 }}</h2>
          @if (local?.mensaje()) {
            <p role="status">{{ local?.mensaje() }}</p>
          }
          @if (conflicto()) {
            <p role="alert">{{ conflicto() }}</p>
          }
          <fieldset [disabled]="ocupado() || !!conflicto()">
            <legend>Propuesta de continuidad</legend>
            <label
              >Producto de origen<select
                name="productoId"
                [(ngModel)]="propuesta.productoId"
                (ngModelChange)="conservar()"
                required
              >
                <option value="">Elegir producto</option>
                @for (p of oficiales(); track p.id) {
                  <option [value]="p.id">{{ p.nombre }}</option>
                }
              </select></label
            >
            <label
              >Ventana trimestral<select
                name="periodo"
                [(ngModel)]="propuesta.periodo"
                (ngModelChange)="conservar()"
              >
                @for (m of ['01', '04', '07', '10']; track m) {
                  <option [value]="d.plan.anio + '-' + m + '-01'">
                    Trimestre {{ $index + 1 }}
                  </option>
                }
              </select></label
            >
            @for (c of campos; track c[0]) {
              <label
                >{{ c[1]
                }}<textarea
                  required
                  maxlength="2000"
                  [name]="c[0]"
                  [attr.name]="c[0]"
                  [(ngModel)]="propuesta[c[0]]"
                  (ngModelChange)="conservar()"
                ></textarea>
              </label>
            }
          </fieldset>
          <button class="button button-primary" [disabled]="ocupado() || !!conflicto()">
            Solicitar continuidad
          </button>
          <button
            type="button"
            class="button button-secondary"
            [disabled]="ocupado()"
            (click)="descartar()"
          >
            Descartar propuesta local
          </button>
        </form>
      }
      <h2>Solicitudes y autorizaciones</h2>
      @for (e of registros(); track e.id) {
        <article class="panel">
          <h3>{{ e.producto }} · {{ e.estado }}</h3>
          <a [routerLink]="['/poas', e.poa_id]">Origen: POA {{ e.anio_destino - 1 }}</a> · Destino:
          {{ e.anio_destino }}
          <p>Solicitado por {{ e.sujeto }} · {{ e.fecha }}</p>
          @for (c of campos; track c[0]) {
            <p>{{ c[1] }}: {{ e.solicitud[c[0]] }}</p>
          }
          @for (acto of e.decisiones; track $index) {
            <p>{{ acto.estado }} · {{ acto.sujeto }} · {{ acto.fecha }} · {{ acto.motivo }}</p>
          }
          @if (
            e.estado === 'solicitada' ||
            (e.estado === 'autorizada' &&
              e.anio_destino === d.plan.anio &&
              rol === 'ResponsableArea')
          ) {
            <form (submit)="enviar($event, e)">
              @if (e.estado === 'autorizada') {
                <p>
                  Programa primero el trabajo pendiente con una meta explícita. Vincularlo no lo
                  aprueba.
                </p>
                <input type="hidden" name="accion" value="vincular" /><label
                  >Producto en borrador<select required name="productoDestino">
                    <option value="">Seleccionar</option>
                    @for (p of d.productos; track p.id) {
                      @if (p.estado === 'borrador') {
                        <option [value]="p.id">{{ p.nombre }}</option>
                      }
                    }
                  </select></label
                >
              } @else if (rol === 'ResponsableArea') {
                <input type="hidden" name="accion" value="retirar" />Retirar solicitud
              } @else {
                <label
                  >Resolución<select required name="accion">
                    <option value="">Elegir decisión</option>
                    <option value="autorizar">Autorizar</option>
                    <option value="rechazar">Rechazar</option>
                  </select></label
                >
              }
              <label
                >Motivo de la decisión<textarea required name="motivo" maxlength="2000"></textarea>
              </label>
              <button class="button button-primary" [disabled]="ocupado()">Guardar decisión</button>
            </form>
          }
        </article>
      } @empty {
        <p>No hay solicitudes de continuidad para este POA.</p>
      }
    }
  `,
  styleUrl: './poa-continuidad.css',
})
export class PoaContinuidad {
  private http = inject(HttpClient);
  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  private readonly sesion = inject(Session);
  private readonly destroy = inject(DestroyRef);
  private readonly drafts = inject(BorradoresLocales);
  get rol() {
    return this.sesion.active()?.rol;
  }
  local: BorradorLocal<Propuesta> | null = null;
  propuesta: Propuesta = {
    productoId: '',
    periodo: '',
    ejecucion: '',
    completadas: '',
    pendientes: '',
    metas: '',
    evidencias: '',
    motivo: '',
    respaldo: '',
  };
  readonly conflicto = signal('');
  private base = '';
  private vigente = true;
  readonly campos = [
    ['ejecucion', 'Estado de ejecución'],
    ['completadas', 'Actividades completadas'],
    ['pendientes', 'Actividades pendientes'],
    ['metas', 'Metas pendientes'],
    ['evidencias', 'Evidencias'],
    ['motivo', 'Justificación'],
    ['respaldo', 'Respaldo de la decisión institucional previa'],
  ];
  readonly datos = signal<Plan | null>(null);
  readonly registros = signal<Expediente[]>([]);
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly mensaje = signal('');
  constructor() {
    if (this.rol === 'ResponsableArea') {
      this.local = this.drafts.abrir('continuidad', this.id);
      const copia = this.local.leer(
        (valor): valor is Propuesta =>
          !!valor &&
          typeof valor === 'object' &&
          Object.keys(this.propuesta).every(
            (k) => typeof (valor as Record<string, unknown>)[k] === 'string',
          ),
      );
      if (copia) {
        this.propuesta = { ...copia.valor };
        this.base = copia.base;
      }
    }
    this.sesion.contextChanged.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.vigente = false;
      this.local = null;
      this.datos.set(null);
      this.registros.set([]);
      this.propuesta = { productoId: '', periodo: '' };
      this.base = '';
      this.ocupado.set(false);
      this.error.set('El ámbito cambió. Abre de nuevo el expediente.');
    });
    this.cargar();
  }
  conservar() {
    if (this.conflicto() || !this.datos()) return;
    this.base = this.oficiales().find((p) => p.id === this.propuesta.productoId)?.versionId ?? '';
    this.local?.guardar({ ...this.propuesta }, this.base);
  }
  descartar() {
    this.local?.eliminar();
    this.propuesta = {
      productoId: '',
      periodo: this.datos()?.plan.anio + '-01-01',
      ...Object.fromEntries(this.campos.map((c) => [c[0], ''])),
    };
    this.base = '';
    this.conflicto.set('');
  }
  oficiales() {
    const d = this.datos();
    return (
      d?.productos.filter((p) =>
        d.composiciones.some((c) => c.versionId === p.versionId && c.estado === 'publicada'),
      ) ?? []
    );
  }
  cargar() {
    if (!this.vigente) return;
    const url = '/api/v1/poas/' + encodeURIComponent(this.id);
    forkJoin({
      plan: this.http.get<Plan>(url + '/programacion'),
      lista: this.http.get<Expediente[]>(url + '/continuidades'),
    })
      .pipe(takeUntil(this.sesion.contextChanged), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.datos.set(r.plan);
          this.registros.set(r.lista);
          if (!this.propuesta.periodo) this.propuesta.periodo = r.plan.plan.anio + '-01-01';
          if (
            this.propuesta.productoId &&
            this.base !==
              this.oficiales().find((p) => p.id === this.propuesta.productoId)?.versionId
          )
            this.conflicto.set(
              'El producto cambió de versión o dejó de estar publicado. La propuesta se conserva para consulta; descártala para preparar otra.',
            );
          this.ocupado.set(false);
        },
        error: () => {
          this.error.set('No se pudo actualizar el expediente.');
          this.ocupado.set(false);
        },
      });
  }
  enviar(event: Event, e?: Expediente) {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    if (
      !this.vigente ||
      this.ocupado() ||
      (!e && (this.rol !== 'ResponsableArea' || this.conflicto())) ||
      !form.reportValidity()
    )
      return;
    const url =
      '/api/v1/poas/' +
      encodeURIComponent(e?.poa_id ?? this.id) +
      '/continuidades' +
      (e ? '/' + e.id + '/decision' : '');
    const body: Record<string, string> = {};
    if (e) new FormData(form).forEach((v, k) => (body[k] = String(v).trim()));
    else
      for (const k of ['productoId', 'periodo', ...this.campos.map((c) => c[0])])
        body[k] = this.propuesta[k].trim();
    this.ocupado.set(true);
    this.error.set('');
    this.mensaje.set('');
    if (!e) this.local?.guardar({ ...this.propuesta }, this.base, true);
    this.http
      .post(url, body)
      .pipe(takeUntil(this.sesion.contextChanged), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          if (!e) this.descartar();
          else form.reset();
          this.mensaje.set('Expediente actualizado.');
          this.cargar();
        },
        error: (err: HttpErrorResponse) => {
          if (!e)
            this.local?.guardar(
              { ...this.propuesta },
              this.base,
              err.status === 0 || err.status >= 500,
            );
          this.ocupado.set(false);
          this.error.set(
            err.status === 0 || err.status >= 500
              ? 'No se pudo confirmar el envío. La propuesta se conserva; comprueba el expediente antes de reintentar.'
              : err.error?.title ||
                  'No se guardó. Revisa la ventana, tu asignación, el estado y las metas del producto.',
          );
        },
      });
  }
}
