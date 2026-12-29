import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { Subscription, takeUntil } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { BorradorLocal, BorradoresLocales } from '../auth/borradores-locales';
import { Session } from '../auth/session';
import { BorradorRecuperado, FormularioConservado } from '../auth/borradores-memoria';

interface Traslado {
  actividadId: string;
  origen: string;
  destino: string;
  cantidad: number | null;
  motivo: string;
}
interface Actividad { id: string; nombre: string; productoId: string; excluida?: boolean }
interface Plan {
  actividades: Actividad[];
  productos: {id: string; versionId: string | null; estado: string}[];
}

interface Solicitud {id:string;propia:boolean;actividad_id:string;origen:string;destino:string;cantidad:number;motivo:string;original:number;reservado:number;reconocido:number;estado:string;sujeto:string;decisiones:{estado:string;motivo:string;fecha:string;sujeto:string}[]}
@Component({selector:'app-poa-reprogramaciones',imports:[DatePipe, DecimalPipe, ReactiveFormsModule, FormularioConservado, BorradorRecuperado],template:`
<section class="panel"><details #panel (toggle)="panel.open && cargar()"><summary>Reprogramaciones del mismo año</summary>
@if(aviso()){<p role="status">{{aviso()}}</p>}@if(error()){<p role="alert">{{error()}}</p>}
@if (rol() === 'ResponsableArea') {
  @if (local?.mensaje(); as mensaje) { <p role="status">{{ mensaje }}</p> }
  @if (conflicto()) { <p role="alert">{{ conflicto() }}</p> }
  <form data-conservado [formGroup]="form" (ngSubmit)="solicitar()">
    <fieldset [disabled]="ocupado() || !!conflicto() || !planCargado()">
    <legend class="sr-only">Solicitud de traslado</legend>
    <label>Actividad
      <select formControlName="actividadId" name="actividadId" required>
        <option value="">Selecciona una actividad</option>
        @for (a of actividades(); track a.id) { <option [value]="a.id">{{ a.nombre }}</option> }
      </select>
    </label>
    <label>Mes de origen<input type="month" formControlName="origen" name="origen" required></label>
    @if (saldo(); as b) {
      <p role="status">{{b.programado}} programadas · {{b.reconocido}} reconocidas · {{b.reservado}} pendientes de verificación · {{b.disponible}} disponibles.</p>
    }
    <label>Mes de destino<input type="month" formControlName="destino" name="destino" required></label>
    <label>Cantidad que se traslada<input type="number" formControlName="cantidad" name="cantidad" step="0.0001" min="0.0001" [attr.max]="saldo()?.disponible" required></label>
    <label>Justificación<textarea formControlName="motivo" name="motivo" maxlength="1000" required></textarea></label>
    <button class="button button-primary" [disabled]="ocupado() || !saldo()?.disponible || form.invalid || !!conflicto()">Solicitar traslado</button>
    </fieldset>
  </form>
  @if (local?.mensaje()) {
    <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="descartar()">Descartar propuesta local</button>
  }
}
@for(s of solicitudes();track s.id){<article><h3>{{s.origen}} → {{s.destino}} · {{s.estado}}</h3><p>{{s.cantidad}} solicitadas · {{s.motivo}}</p><p>Al solicitar: {{s.original}} programadas, {{s.reconocido}} reconocidas y {{s.reservado}} pendientes de verificación.</p>
<p>Desviación original (reconocido menos programado): {{s.reconocido - s.original | number:'1.0-4'}}.</p>
@for(d of s.decisiones;track $index){<p>{{d.fecha | date:'dd/MM/yyyy, HH:mm'}} · {{d.sujeto}} · {{d.estado}}: {{d.motivo}}</p>}
@if(acciones(s).length){<form [conservar]="url() + '/' + s.id" #copia="conservado" (submit)="enviar($event,s.id)"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Decisión<select name="accion">@for(a of acciones(s);track a){<option [value]="a">{{a}}</option>}</select></label><label>Motivo<textarea name="motivo" maxlength="1000" required></textarea></label><button class="button button-primary" [disabled]="ocupado()">Registrar decisión</button></form>}</article>}@empty{@if(listo()){<p>No hay solicitudes.</p>}}
</details></section>`,styleUrl:'./poa-reprogramaciones.css'})
export class PoaReprogramaciones {
  readonly url=()=>this.planUrl()+'/reprogramaciones'; private http=inject(HttpClient);private sesion=inject(Session);
  readonly planUrl = input.required<string>();
  readonly actividades = signal<Actividad[]>([]);
  readonly saldo = signal<{programado:number;reconocido:number;reservado:number;disponible:number} | null>(null);
  readonly planCargado = signal(false);
  readonly conflicto = signal('');
  private readonly destroy = inject(DestroyRef);
  private readonly drafts = inject(BorradoresLocales);
  private readonly fb = inject(FormBuilder);
  readonly form = this.fb.group({
    actividadId: this.fb.nonNullable.control(''),
    origen: this.fb.nonNullable.control(''),
    destino: this.fb.nonNullable.control(''),
    cantidad: this.fb.control<number | null>(null),
    motivo: this.fb.nonNullable.control(''),
  });
  local: BorradorLocal<Traslado> | null = null;
  private consulta?: Subscription;
  private cargaPlan?: Subscription;
  private cargaSolicitudes?: Subscription;
  private versiones = new Map<string, string>();
  private base = '';
  private claveSaldo = '';

  ngOnInit() {
    if (this.rol() !== 'ResponsableArea') return;
    this.local = this.drafts.abrir('reprogramacion', this.planUrl());
    const copia = this.local.leer((valor): valor is Traslado => {
      if (!valor || typeof valor !== 'object') return false;
      const v = valor as Partial<Traslado>;
      return typeof v.actividadId === 'string' && typeof v.origen === 'string'
        && typeof v.destino === 'string' && typeof v.motivo === 'string'
        && (v.cantidad === null || typeof v.cantidad === 'number');
    });
    if (copia) {
      this.base = copia.base;
      this.form.patchValue(copia.valor, {emitEvent: false});
    }
    this.sesion.contextChanged.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.limpiar();
      this.planCargado.set(false);
      this.actividades.set([]);
      this.solicitudes.set([]);
      this.local = null;
    });
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      if (this.conflicto() || !this.planCargado()) return;
      const datos = this.form.getRawValue();
      this.base = this.versiones.get(datos.actividadId) ?? '';
      this.local?.guardar(datos, this.base);
      this.consultarSaldo();
    });
  }

  private consultarSaldo() {
    const {actividadId, origen} = this.form.getRawValue();
    const clave = actividadId + '/' + origen;
    if (clave === this.claveSaldo) return;
    this.claveSaldo = clave;
    this.consulta?.unsubscribe();
    this.saldo.set(null);
    this.error.set('');
    if (!actividadId || !origen || !this.versiones.has(actividadId)) return;
    this.consulta = this.http.get<NonNullable<ReturnType<typeof this.saldo>>>(this.planUrl() + '/ejecucion/saldo',
      {params: {actividadId, periodo: origen + '-01'}}).pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: b => this.saldo.set(b),
        error: () => this.error.set('No hay saldo consultable para esta actividad y mes.'),
      });
  }

  private limpiar() {
    this.consulta?.unsubscribe();
    this.form.reset(undefined, {emitEvent: false});
    this.saldo.set(null);
    this.conflicto.set('');
    this.error.set('');
    this.base = this.claveSaldo = '';
  }

  descartar() {
    this.local?.eliminar();
    this.limpiar();
  }
  readonly rol=()=>this.sesion.active()?.rol;readonly solicitudes=signal<Solicitud[]>([]);readonly aviso=signal('');readonly error=signal('');readonly ocupado=signal(false);readonly listo=signal(false);
  acciones(s:Solicitud){const r=this.rol();if(s.estado==='aprobada' && r==='DirectorPlanificacion')return ['aplicar'];if(r==='ResponsableArea' && s.propia && ['solicitada','remitida'].includes(s.estado))return ['retirar'];if(s.estado==='remitida' && r==='MaximaAutoridad')return ['aprobar','rechazar'];if(s.estado==='solicitada' && ['DirectorPlanificacion','AnalistaPlanificacion','Planificador'].includes(r??''))return ['remitir'];return [];}
  cargar() {
    this.listo.set(false);
    this.error.set('');
    if (this.rol() === 'ResponsableArea') {
      this.planCargado.set(false);
      this.consulta?.unsubscribe();
      this.saldo.set(null);
      this.cargaPlan?.unsubscribe();
      this.cargaPlan = this.http.get<Plan>(this.planUrl() + '/programacion')
        .pipe(takeUntil(this.sesion.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
          next: plan => {
            const productos = new Map(plan.productos.filter(p => p.versionId && p.estado !== 'descartado')
              .map(p => [p.id, p.versionId!]));
            const actividades = plan.actividades.filter(a => !a.excluida && productos.has(a.productoId));
            this.actividades.set(actividades);
            this.versiones = new Map(actividades.map(a => [a.id, productos.get(a.productoId)!]));
            this.planCargado.set(true);
            const id = this.form.controls.actividadId.value;
            if (id && this.base !== this.versiones.get(id)) {
              this.conflicto.set('La actividad cambió de versión o dejó de estar disponible. Conservamos la propuesta para consulta.');
              this.saldo.set(null);
              return;
            }
            this.claveSaldo = '';
            this.consultarSaldo();
          },
          error: () => this.error.set('No se pudieron cargar las actividades.'),
        });
    }
    this.cargaSolicitudes?.unsubscribe();
    this.cargaSolicitudes = this.http.get<Solicitud[]>(this.url()).pipe(takeUntil(this.sesion.contextChanged), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: s => { this.solicitudes.set(s); this.listo.set(true); },
        error: () => this.error.set('No se pudieron consultar las reprogramaciones.'),
      });
  }

  solicitar() {
    const datos = this.form.getRawValue();
    const disponible = this.saldo()?.disponible;
    if (this.rol() !== 'ResponsableArea' || !this.planCargado() || this.ocupado() || this.conflicto() || this.form.invalid
      || !disponible || !datos.cantidad || datos.cantidad > disponible || !datos.motivo.trim()) return;
    this.local?.guardar(datos, this.base, true);
    this.registrar(this.url(), {...datos, origen: datos.origen + '-01', destino: datos.destino + '-01',
      motivo: datos.motivo.trim()}, () => this.descartar(),
      err => this.local?.guardar(datos, this.base, err.status === 0 || err.status >= 500));
  }

  enviar(event: Event, id: string) {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    if (this.ocupado() || !form.reportValidity()) return;
    const datos = new FormData(form);
    this.registrar(this.url() + '/' + id + '/decision',
      {accion: datos.get('accion'), motivo: String(datos.get('motivo')).trim()}, () => form.reset());
  }

  private registrar(url: string, datos: object, confirmado: () => void, fallo?: (e: HttpErrorResponse) => void) {
    this.ocupado.set(true);
    this.aviso.set('');
    this.error.set('');
    this.http.post(url, datos).pipe(takeUntil(this.sesion.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        confirmado();
        this.ocupado.set(false);
        this.aviso.set('Operación registrada.');
        this.cargar();
      },
      error: (err: HttpErrorResponse) => {
        this.ocupado.set(false);
        fallo?.(err);
        this.error.set(err.error?.title || 'No se guardó la operación. Comprueba la ventana, el saldo y el estado.');
      },
    });
  }
}
