import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, takeUntil } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BorradoresLocales, BorradorLocal } from '../auth/borradores-locales';
import { Session } from '../auth/session';
import { BorradorRecuperado, FormularioConservado } from '../auth/borradores-memoria';

interface Plan {
  plan: { anio: number; estado: string };
  productos: { id: string; nombre: string; estado: string; versionId: string | null }[];
  composiciones: { versionId: string; estado: string }[];
}
interface DistribucionRegistrada {
  actividadId: string;
  nombreActividad: string;
  meses: (number | null)[];
}
interface Expediente {
  id: string;
  poa_id: string;
  producto: string;
  estado: string;
  anio_destino: number;
  fecha: string;
  sujeto: string;
  solicitud: Record<string, string | boolean | DistribucionRegistrada[] | undefined>;
  decisiones: { estado: string; fecha: string; motivo: string; sujeto: string }[];
}
interface DistribucionActividad {
  actividadId: string;
  meses: (string | null)[];
}
interface SaldoActividad {
  actividadId: string;
  nombre: string;
  unidad: string;
  regla: string | null;
  programado: number | null;
  reconocido: number | null;
  reservado: number | null;
  saldoVerificado: number | null;
  estadoSaldo: 'sin_datos' | 'verificado';
}
interface Propuesta {
  productoId: string;
  periodo: string;
  distribucionMensual?: DistribucionActividad[];
  confirmarDistribucion?: boolean;
  [campo: string]: string | DistribucionActividad[] | boolean | undefined;
}
@Component({
  imports: [RouterLink, FormsModule, FormularioConservado, BorradorRecuperado],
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
                (ngModelChange)="cambiarProducto()"
                required
              >
                <option value="">Elegir producto</option>
                @for (p of oficiales(); track p.id) {
                  <option [value]="p.id">{{ p.nombre }}</option>
                }
              </select></label
            >
            <button type="button" class="button button-secondary" [disabled]="!propuesta.productoId || ocupado()" (click)="consultarSaldo()">
              Consultar saldo verificado y preparar borrador
            </button>
            @if (saldo(); as actividades) {
              <section class="saldo" aria-labelledby="saldo-titulo">
                <h3 id="saldo-titulo">Saldo del producto de origen</h3>
                <p>La consulta no cambia el POA de origen. El reservado se muestra aparte y no se incorpora al saldo disponible.</p>
                @for (a of actividades; track a.actividadId) {
                  <fieldset class="saldo-actividad">
                    <legend>{{ a.nombre }} · {{ a.unidad }}</legend>
                    @if (a.estadoSaldo === 'sin_datos') {
                      <p>No hay datos de saldo para esta actividad.</p>
                    } @else {
                      <p>Programado {{ a.programado }} · reconocido {{ a.reconocido }} · reservado {{ a.reservado }}</p>
                      @if (a.regla === 'acumulativa' && a.saldoVerificado !== null) {
                        <p>Saldo acumulativo verificado: <strong>{{ a.saldoVerificado }}</strong></p>
                        <p>El saldo inicial se propone en enero. Puedes repartirlo entre los meses antes de confirmar.</p>
                        <p>Distribución propuesta: {{ totalDe(a.actividadId) }} de {{ a.saldoVerificado }}</p>
                        @if (totalDe(a.actividadId) > a.saldoVerificado) {
                          <p role="alert">La distribución supera el saldo verificado.</p>
                        }
                        <div class="meses">
                          @for (mes of meses; track mes; let i = $index) {
                            <label>{{ mes }} {{ d.plan.anio + 1 }}
                              <input type="number" min="0" step="0.0001" [name]="'saldo-' + a.actividadId + '-' + i"
                                [ngModel]="mesDe(a.actividadId, i)" (ngModelChange)="editarMes(a.actividadId, i, $event)" />
                            </label>
                          }
                        </div>
                      } @else {
                        <p>La regla «{{ a.regla || 'sin regla' }}» no tiene una distribución automática definida.</p>
                      }
                    }
                  </fieldset>
                }
                <label class="confirmacion"><input type="checkbox" name="confirmarDistribucion" [(ngModel)]="propuesta.confirmarDistribucion"
                  (ngModelChange)="conservar()" required /> Confirmo enviar esta propuesta para revisión; la distribución no modifica ni aprueba ningún POA.</label>
              </section>
            }
            <label
              >Ventana trimestral<select
                name="periodo"
                aria-describedby="ayuda-periodo"
                [(ngModel)]="propuesta.periodo"
                (ngModelChange)="cambioPropuesta()"
              >
                @for (m of ['01', '04', '07', '10']; track m) {
                  <option [value]="d.plan.anio + '-' + m + '-01'">
                    Trimestre {{ $index + 1 }}
                  </option>
                }
              </select>
              <small id="ayuda-periodo">Envía la solicitud dentro de la ventana autorizada, antes del cierre del trimestre.</small>
            </label>
            @for (c of campos; track c[0]) {
              <label
                >{{ c[1]
                }}<textarea
                  required
                  maxlength="2000"
                  [name]="c[0]"
                  [attr.name]="c[0]"
                  [ngModel]="campo(c)"
                  (ngModelChange)="propuesta[c[0]] = $event; cambioPropuesta()"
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
          @for (fila of distribucionDe(e); track fila.actividadId) {
            <p>Distribución propuesta · {{ fila.nombreActividad }}: {{ mesesTexto(fila) }}</p>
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
            <form [conservar]="id + '/continuidad/' + e.id" #copia="conservado" (submit)="enviar($event, e)">
              <sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" />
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
  readonly saldo = signal<SaldoActividad[] | null>(null);
  readonly meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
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
          Object.entries(valor as Record<string, unknown>).every(([k, v]) =>
            k === 'distribucionMensual'
              ? Array.isArray(v) && v.every(x => !!x && typeof x === 'object' && typeof x.actividadId === 'string' &&
                Array.isArray(x.meses) && x.meses.length === 12 && x.meses.every((m: unknown) =>
                  m === null || typeof m === 'string' && Number.isFinite(Number(m)) && Number(m) >= 0 && Number(m) * 10000 % 1 === 0,
                ))
              : k === 'confirmarDistribucion' ? typeof v === 'boolean' : typeof v === 'string',
          ),
      );
      if (copia) {
        this.propuesta = { ...copia.valor };
        if (this.propuesta.distribucionMensual) this.propuesta.confirmarDistribucion = false;
        this.base = copia.base;
      }
    }
    this.sesion.contextChanged.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.vigente = false;
      this.local = null;
      this.datos.set(null);
      this.registros.set([]);
      this.saldo.set(null);
      this.propuesta = { productoId: '', periodo: '' };
      this.base = '';
      this.ocupado.set(false);
      this.error.set('El ámbito cambió. Abre de nuevo el expediente.');
    });
    this.cargar();
  }
  campo(c: string[]) { return String(this.propuesta[c[0]] ?? ''); }
  distribucionDe(e: Expediente): DistribucionRegistrada[] {
    const datos = e.solicitud['distribucionMensual'];
    return Array.isArray(datos) ? datos : [];
  }
  mesesTexto(fila: DistribucionRegistrada) {
    return fila.meses.map(valor => valor === null ? '—' : String(valor)).join(' · ');
  }
  cambiarProducto() {
    this.saldo.set(null);
    delete this.propuesta.distribucionMensual;
    this.propuesta.confirmarDistribucion = false;
    this.conservar();
  }
  cambioPropuesta() {
    this.propuesta.confirmarDistribucion = false;
    this.conservar();
  }
  mesDe(actividadId: string, indice: number) {
    return this.propuesta.distribucionMensual?.find(x => x.actividadId === actividadId)?.meses[indice] ?? null;
  }
  totalDe(actividadId: string) {
    return (this.propuesta.distribucionMensual?.find(x => x.actividadId === actividadId)?.meses ?? [])
      .reduce((total, valor) => total + (valor === null || valor.trim() === '' ? 0 : Number(valor)), 0);
  }
  editarMes(actividadId: string, indice: number, valor: string | number | null) {
    const actuales = this.propuesta.distribucionMensual ?? [];
    let fila = actuales.find(x => x.actividadId === actividadId);
    if (!fila) { fila = { actividadId, meses: Array<string | null>(12).fill(null) }; actuales.push(fila); }
    fila.meses[indice] = valor === '' || valor === null ? null : String(valor);
    this.propuesta.distribucionMensual = actuales;
    this.propuesta.confirmarDistribucion = false;
    this.conservar();
  }
  consultarSaldo() {
    if (this.rol !== 'ResponsableArea' || !this.propuesta.productoId || this.ocupado()) return;
    this.ocupado.set(true);
    this.saldo.set(null);
    this.propuesta.confirmarDistribucion = false;
    this.error.set('');
    this.http.post<{ saldoPorActividad: SaldoActividad[] }>(
      `/api/v1/poas/${encodeURIComponent(this.id)}/continuidades/saldo-continuidad`,
      { productoId: this.propuesta.productoId },
    ).pipe(takeUntil(this.sesion.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
      next: ({ saldoPorActividad }) => {
        this.saldo.set(saldoPorActividad);
        const actuales = this.propuesta.distribucionMensual ?? [];
        this.propuesta.distribucionMensual = saldoPorActividad
          .filter(a => a.estadoSaldo === 'verificado' && a.regla === 'acumulativa' && a.saldoVerificado !== null)
          .map(a => actuales.find(x => x.actividadId === a.actividadId) ?? {
            actividadId: a.actividadId,
            meses: [a.saldoVerificado ? String(a.saldoVerificado) : null, ...Array(11).fill(null)],
          });
        this.propuesta.confirmarDistribucion = false;
        this.conservar();
        this.ocupado.set(false);
      },
      error: () => { this.ocupado.set(false); this.error.set('No se pudo verificar el saldo del producto publicado.'); },
    });
  }
  conservar() {
    if (this.conflicto() || !this.datos()) return;
    this.base = this.oficiales().find((p) => p.id === this.propuesta.productoId)?.versionId ?? '';
    this.local?.guardar({ ...this.propuesta }, this.base);
  }
  descartar() {
    this.local?.eliminar();
    this.saldo.set(null);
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
    const body: Record<string, unknown> = {};
    if (e) new FormData(form).forEach((v, k) => (body[k] = String(v).trim()));
    else {
      for (const k of ['productoId', 'periodo', ...this.campos.map((c) => c[0])])
        body[k] = String(this.propuesta[k] ?? '').trim();
      if (this.propuesta.distribucionMensual) {
        body['distribucionMensual'] = this.propuesta.distribucionMensual.map(x => ({
          actividadId: x.actividadId,
          meses: x.meses.map(v => v === null || v.trim() === '' ? null : Number(v)),
        }));
        body['confirmarDistribucion'] = this.propuesta.confirmarDistribucion === true;
      }
    }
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
                  (!e && err.status === 409
                    ? 'No se guardó la solicitud. Comprueba que la ventana esté abierta y el trimestre siga sin cerrar. Revisa también el saldo del producto.'
                    : 'No se guardó. Revisa la ventana, tu asignación, el estado y las metas del producto.'),
          );
        },
      });
  }
}
