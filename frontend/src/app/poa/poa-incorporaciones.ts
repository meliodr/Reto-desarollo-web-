import { BorradorRecuperado, conservarBorrador } from '../auth/borradores-memoria';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { SlicePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Session } from '../auth/session';

interface Expediente {
  id: string; productoId: string; producto: string; justificacion: string; estado: string;
  propia: boolean; correcciones: {campo?: string; propuesto?: string; motivo?: string; valorCorregido?: string}[];
  decisiones: {accion: string; motivo: string|null; fecha: string; sujeto: string}[];
  versionProducto: string|null; versionPoa: string|null;
}

@Component({
  imports: [FormsModule, SlicePipe, RouterLink, BorradorRecuperado],
  templateUrl: './poa-incorporaciones.html',
  styleUrl: './poa-incorporaciones.css',
})
export class PoaIncorporaciones {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);
  readonly id = this.route.snapshot.paramMap.get('id')!;
  readonly url = `/api/v1/poas/${encodeURIComponent(this.id)}/incorporaciones`;
  readonly rows = signal<Expediente[]>([]);
  readonly loading = signal(true);
  readonly consultaFallida = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  private readonly session = inject(Session);
  readonly role = computed(() => this.session.active()?.rol);
  readonly axes = signal<{id:string; nombre:string; activo:boolean}[]>([]);
  readonly formOpen = signal(false);
  readonly isForm = computed(() => this.formOpen());
  readonly estados: Record<string,string> = {
    borrador:'Borrador', presentada:'En revisión de Área', observada:'Observada',
    correccion_remitida:'Corrección remitida a Planificación', correccion_autorizada:'Corrección autorizada',
    remitida:'En Planificación', elevada:'Elevada a la Máxima Autoridad', aprobada:'Aprobada, pendiente de publicación',
    publicada:'Publicada', rechazada:'Rechazada',
  };
  nombre = ''; descripcion = ''; actividad = ''; unidad = 'unidad'; medio = ''; justificacion = ''; meta = '1'; ejeId = '';
  meses: (string|null)[] = Array.from({length:12},()=>null);
  ediciones = new Map<string, {motivo:string; campo:string; valor:string}>();
  edicion(id:string) {
    if (!this.ediciones.has(id)) this.ediciones.set(id, {motivo:'', campo:'descripcion', valor:''});
    return this.ediciones.get(id)!;
  }

  private datos() {
    return {nombre:this.nombre, descripcion:this.descripcion, actividad:this.actividad, unidad:this.unidad,
      medio:this.medio, justificacion:this.justificacion, meta:this.meta, ejeId:this.ejeId, meses:[...this.meses]};
  }
  private readonly enBlanco = JSON.stringify(this.datos());
  readonly borrador = conservarBorrador({
    nombre: () => this.url,
    enCurso: () => this.busy(),
    leer: () => this.formOpen() && JSON.stringify(this.datos()) !== this.enBlanco ? this.datos() : null,
    restaurar: previo => { if (previo) { Object.assign(this, previo); this.formOpen.set(true); } },
  });
  readonly borradorDecisiones = conservarBorrador({
    nombre: () => this.url + '/decisiones',
    enCurso: () => this.busy(),
    leer: () => [...this.ediciones].filter(([, e]) => e.motivo.trim() || e.valor.trim()),
    restaurar: previas => { this.ediciones = new Map(previas); },
  });

  canLeave() { return !this.busy(); }

  descartar() {
    this.formOpen.set(false);
    this.reset();
    this.unidad = 'unidad';
    this.borrador.limpiar();
  }

  constructor() {
    this.load();
    this.http.get<{ejes:{id:string;nombre:string;activo:boolean}[]}>(`/api/v1/poas/${encodeURIComponent(this.id)}/alineacion`)
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({next:r=>this.axes.set(r.ejes.filter(e=>e.activo)),error:()=>this.axes.set([])});
  }
  load() {
    this.loading.set(true); this.consultaFallida.set(false); this.error.set('');
    this.http.get<Expediente[]>(this.url).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:rows=>{
        this.rows.set(rows);
        this.loading.set(false);
        if (this.role() === 'ResponsableArea' && !this.session.active()?.soloLectura) this.borrador.recuperar();
        this.borradorDecisiones.recuperar();
        for (const id of this.ediciones.keys()) {
          const e = rows.find(x => x.id === id);
          if (!e || !this.acciones(e).length) this.ediciones.delete(id);
        }
        if (!this.borradorDecisiones.hayCambios()) this.borradorDecisiones.limpiar();
      },
      error:e=>{this.consultaFallida.set(true);this.error.set(this.message(e));this.loading.set(false);},
    });
  }
  crear() {
    if(this.busy())return;
    this.run(this.http.post(this.url,{nombre:this.nombre,descripcion:this.descripcion,actividad:this.actividad,unidad:this.unidad,
      medioVerificacion:this.medio,justificacion:this.justificacion,meta:this.meta,meses:this.meses,ejeId:this.ejeId||null}),
      'Borrador de incorporación guardado.',()=>this.descartar());
  }
  acciones(e:Expediente):string[] {
    if(e.estado==='borrador'&&e.propia&&this.role()==='ResponsableArea')return ['presentar'];
    if(e.estado==='presentada'&&this.role()==='DirectorArea')return ['observar','autorizar','rechazar'];
    if(e.estado==='observada'&&this.role()==='DirectorArea')return ['remitir_correccion'];
    if(e.estado==='correccion_remitida'&&this.role()==='DirectorPlanificacion')return ['autorizar_correccion'];
    if(e.estado==='correccion_autorizada'&&e.propia&&this.role()==='ResponsableArea')return ['corregir'];
    if(e.estado==='remitida'&&this.role()==='DirectorPlanificacion')return ['elevar','rechazar'];
    if(e.estado==='elevada'&&this.role()==='MaximaAutoridad')return ['aprobar','rechazar'];
    if(e.estado==='aprobada'&&this.role()==='DirectorPlanificacion')return ['publicar'];
    return [];
  }
  label(a:string) {return ({rechazar:'Rechazar solicitud',presentar:'Presentar solicitud',observar:'Observar',autorizar:'Autorizar por Área',
    remitir_correccion:'Remitir corrección a Planificación',autorizar_correccion:'Autorizar corrección',
    corregir:'Corregir y presentar',elevar:'Elevar a la Máxima Autoridad',aprobar:'Aprobar',publicar:'Publicar nueva versión del POA'} as Record<string,string>)[a]??a;}
  decidir(e:Expediente,accion:string) {
    const {motivo,campo,valor} = this.edicion(e.id);
    const body={accion,motivo:motivo.trim()||null,campo:accion==='remitir_correccion'?campo:null,
      valor:['remitir_correccion','corregir'].includes(accion)?valor:null};
    this.run(this.http.post(`${this.url}/${e.id}/decision`,body),`${this.label(accion)}: registrada.`,()=>this.ediciones.delete(e.id));
  }
  private reset(){this.nombre=this.descripcion=this.actividad=this.medio=this.justificacion='';this.meta='1';this.ejeId='';this.meses=Array.from({length:12},()=>null);}
  private run(req:ReturnType<HttpClient['post']>,ok:string,done?:()=>void){if(this.busy())return;this.notice.set('');this.busy.set(true);this.error.set('');req.pipe(takeUntilDestroyed(this.destroy)).subscribe({
    next:()=>{this.busy.set(false);this.notice.set(ok);done?.();this.load();},error:e=>{this.busy.set(false);this.error.set(this.message(e));}});}
  private message(e:HttpErrorResponse){return e.error?.title??Object.values(e.error?.errors??{}).flat()[0]??'No se pudo completar la operación.';}
}
