import {Component,DestroyRef,effect,inject,input,output,signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {takeUntil} from 'rxjs';
import {Session} from '../auth/session';
import {FormsModule} from '@angular/forms';
import {HttpClient,HttpErrorResponse} from '@angular/common/http';
import {IncidenciaFila,revisarFilasExcel} from './revision-filas-excel';
interface Responsable {emisor:string;sujeto:string}
interface Fila {filaExcel:number;codigo:string;producto:string;actividad:string;unidad:string;meta:string;meses:(string|null)[];responsable:string;eje?:string}
interface EjeExcel {id:string;nombre:string;activo:boolean;objetivos:{id:string;codigo:string;nombre:string;activo:boolean}[]}
interface Revision {id:string;confirmada:boolean;estrategia?:{versionId:string;nombre:string;numero:number;ejes:EjeExcel[]}|null;revision:{institucion:string;area:string;periodo:string;filas:Fila[];incidencias:{fila:number;campo:string;causa:string}[]}}
@Component({selector:'sisplan-revision-excel',imports:[FormsModule],styleUrl:'./revision-excel-poa.css',template:`<details><summary>Revisar matriz Excel del POA</summary>
<p>Revisa todas las filas. Solo la confirmación incorpora productos al borrador.</p>
<label>Matriz institucional (.xlsx) <input type="file" accept=".xlsx" #archivo [disabled]="ocupado()" (change)="cargar(archivo.files?.[0]); archivo.value=''" /></label>
@if(error()){<p role="alert">{{error()}}</p>}
@if(datos(); as carga){<p>{{carga.revision.institucion}} · {{carga.revision.area}} · {{carga.revision.periodo}}</p>
@if(carga.confirmada){<p role="status">Matriz incorporada al borrador.</p>} @else {
<p>{{carga.revision.filas.length}} filas para revisar. Los datos de origen se conservan aunque corrijas la propuesta.</p>
@if(carga.estrategia; as estrategia){<p>Integración con {{estrategia.nombre}} · Versión {{estrategia.numero}}. Selecciona el eje de cada fila; no se asignan correspondencias automáticamente.</p>}
@for(i of carga.revision.incidencias;track $index){<p>Origen, fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}
@for(f of propuestas;track f.filaExcel){<details><summary>Fila {{f.filaExcel}} · {{ f.producto }}</summary><fieldset [disabled]="ocupado()"><legend>Correcciones de la fila {{f.filaExcel}}</legend>
<label>Código <input [(ngModel)]="f.codigo" (ngModelChange)="invalidarComprobacion()" /></label><label>Producto <textarea [(ngModel)]="f.producto"></textarea></label>
<label>Actividad <textarea [(ngModel)]="f.actividad" (ngModelChange)="invalidarComprobacion()"></textarea></label><label>Unidad del catálogo <input [(ngModel)]="f.unidad" /></label>
<label>Meta anual <input inputmode="decimal" [(ngModel)]="f.meta" (ngModelChange)="invalidarComprobacion()" /></label>
<label>Regla <select [(ngModel)]="f.regla" (ngModelChange)="invalidarComprobacion()"><option value="">Seleccionar regla</option><option value="acumulativa">Suma de aportes</option><option value="valor_final">Último valor</option></select></label>
<div class="meses">@for(m of nombresMes;track m;let n=$index){<label>{{m}} <input inputmode="decimal" [(ngModel)]="f.meses[n]" (ngModelChange)="invalidarComprobacion()" /></label>}</div>
<p>Cargo en origen: {{f.responsable}}</p><label>Cuenta responsable <select [(ngModel)]="f.cuenta"><option [ngValue]="null">Seleccionar responsable</option>@for(r of responsables();track r.emisor+r.sujeto){<option [ngValue]="r">{{r.sujeto}}</option>}</select></label>
<label>Inicio <input type="date" [(ngModel)]="f.inicio" /></label><label>Fin <input type="date" [(ngModel)]="f.fin" /></label>
@if(carga.estrategia; as estrategia){
<p>Eje en origen: {{f.eje || 'Sin eje declarado'}}</p>
<label>Eje de la versión del PEI <select [(ngModel)]="f.ejeId" (ngModelChange)="f.objetivoId=null"><option [ngValue]="null">Seleccionar eje</option>@for(e of estrategia.ejes;track e.id){@if(e.activo){<option [value]="e.id">{{e.nombre}}</option>}}</select></label>
<label>Objetivo estratégico, si corresponde <select [(ngModel)]="f.objetivoId"><option [ngValue]="null">Sin objetivo específico</option>@for(o of objetivos(f.ejeId);track o.id){@if(o.activo){<option [value]="o.id">{{o.codigo}} · {{o.nombre}}</option>}}</select></label>
<label class="constancia">Constancia de Planificación si el eje difiere <textarea maxlength="1000" [(ngModel)]="f.motivoAlineacion" [attr.aria-describedby]="'ayuda-alineacion-excel-'+f.filaExcel"></textarea></label>
<p [id]="'ayuda-alineacion-excel-'+f.filaExcel">Una diferencia con el eje de origen requiere revisión y constancia de Planificación. Se conserva el texto original y la corrección.</p>
}
</fieldset></details>}
<button type="button" [disabled]="ocupado()" (click)="revisar()">Comprobar códigos, actividades y metas</button>
@if(comprobacion(); as incidencias){<div role="status"><p>Comprobación de códigos, actividades y metas: {{incidencias.length}} incidencias. Vuelve a comprobar después de cada cambio; los demás campos se validan al confirmar.</p>@for(i of incidencias;track $index){<p>Fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}</div>}
<button type="button" class="button button-primary" [disabled]="ocupado()" (click)="confirmar(carga)">Confirmar todas las filas en el borrador</button>}}
</details>`})
export class RevisionExcelPoa {
  readonly url=input.required<string>(); readonly etag=input.required<string>();readonly responsables=input.required<Responsable[]>();readonly incorporada=output<void>();readonly datos=signal<Revision|null>(null);readonly error=signal('');readonly ocupado=signal(false);private http=inject(HttpClient);private session=inject(Session);private destroy=inject(DestroyRef);
  readonly nombresMes=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  readonly comprobacion=signal<IncidenciaFila[]|null>(null);
  propuestas:(Fila & {regla:string;cuenta:Responsable|null;inicio:string;fin:string;ejeId:string|null;objetivoId:string|null;motivoAlineacion:string})[]=[];
  private mostrar(r:Revision|null){this.propuestas=(r?.revision.filas??[]).map(f=>({...f,meses:[...f.meses],regla:'',cuenta:null,inicio:'',fin:'',ejeId:null,objetivoId:null,motivoAlineacion:''}));this.comprobacion.set(null);this.datos.set(r);}
  objetivos(eje:string|null){return this.datos()?.estrategia?.ejes.find(e=>e.id===eje)?.objetivos??[];}
  revisar(){this.comprobacion.set(revisarFilasExcel(this.propuestas));}
  invalidarComprobacion(){this.comprobacion.set(null);}
  constructor(){this.session.contextChanged.pipe(takeUntilDestroyed()).subscribe(()=>{this.mostrar(null);this.ocupado.set(false);});effect(cleanup=>{const url=this.url();this.session.active();this.mostrar(null);this.error.set('');this.ocupado.set(false);const sub=this.http.get<Revision|null>(url+'/excel').pipe(takeUntil(this.session.contextChanged)).subscribe({next:r=>this.mostrar(r),error:()=>this.error.set('No se pudo consultar la última revisión.')});cleanup(()=>sub.unsubscribe());});}
  private fallo(e:HttpErrorResponse){const detalles=Object.entries(e.error?.errors??{}).map(([campo,m])=>`${campo}: ${m}`).join('; ');this.error.set(detalles||e.error?.title||'No se pudo guardar. Comprueba el archivo y la versión del expediente.');this.ocupado.set(false);}
  cargar(file?:File){if(!file||this.ocupado())return;if(file.size>3000000){this.error.set('El límite por matriz es 3 MB.');return;}this.ocupado.set(true);this.error.set('');const target=this.url();this.http.post<Revision>(target+'/excel',file,{headers:{'If-Match':this.etag(),'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}}).pipe(takeUntil(this.session.contextChanged),takeUntilDestroyed(this.destroy)).subscribe({next:r=>{if(this.url()===target)this.mostrar(r);this.ocupado.set(false);},error:e=>this.fallo(e)});}
  confirmar(c:Revision){if(this.ocupado()||c.confirmada)return;this.error.set('');this.ocupado.set(true);const target=this.url();const filas=this.propuestas.map(({cuenta,...f})=>({...f,responsable:cuenta,meses:f.meses.map(v=>v?.trim().replace(',','.')||null),meta:f.meta.trim().replace(',','.')}));this.http.post(`${target}/excel/${c.id}/confirmar`,{filas},{headers:{'If-Match':this.etag()}}).pipe(takeUntil(this.session.contextChanged),takeUntilDestroyed(this.destroy)).subscribe({next:()=>{this.ocupado.set(false);if(this.url()===target){this.mostrar({...c,confirmada:true});this.incorporada.emit();}},error:e=>this.fallo(e)});}
}
