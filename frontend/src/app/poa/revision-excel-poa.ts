import {Component,effect,inject,input,output,signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {HttpClient,HttpErrorResponse} from '@angular/common/http';
import {IncidenciaFila,revisarFilasExcel} from './revision-filas-excel';
interface Responsable {emisor:string;sujeto:string}
interface Fila {filaExcel:number;codigo:string;producto:string;actividad:string;unidad:string;meta:string;meses:(string|null)[];responsable:string}
interface Revision {id:string;confirmada:boolean;revision:{institucion:string;area:string;periodo:string;filas:Fila[];incidencias:{fila:number;campo:string;causa:string}[]}}
@Component({selector:'sisplan-revision-excel',imports:[FormsModule],template:`<details><summary>Revisar matriz Excel del POA</summary>
<p>Revisa todas las filas. Solo la confirmación incorpora productos al borrador.</p>
<label>Matriz institucional (.xlsx) <input type="file" accept=".xlsx" #archivo [disabled]="ocupado()" (change)="cargar(archivo.files?.[0]); archivo.value=''" /></label>
@if(error()){<p role="alert">{{error()}}</p>}
@if(datos(); as carga){<p>{{carga.revision.institucion}} · {{carga.revision.area}} · {{carga.revision.periodo}}</p>
@if(carga.confirmada){<p role="status">Matriz incorporada al borrador.</p>} @else {
<p>{{carga.revision.filas.length}} filas para revisar. Los datos de origen se conservan aunque corrijas la propuesta.</p>
@for(i of carga.revision.incidencias;track $index){<p>Origen, fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}
@for(f of propuestas;track f.filaExcel){<details><summary>Fila {{f.filaExcel}} · {{ f.producto }}</summary><fieldset [disabled]="ocupado()"><legend>Correcciones de la fila {{f.filaExcel}}</legend>
<label>Código <input [(ngModel)]="f.codigo" (ngModelChange)="invalidarComprobacion()" /></label><label>Producto <textarea [(ngModel)]="f.producto"></textarea></label>
<label>Actividad <textarea [(ngModel)]="f.actividad" (ngModelChange)="invalidarComprobacion()"></textarea></label><label>Unidad del catálogo <input [(ngModel)]="f.unidad" /></label>
<label>Meta anual <input inputmode="decimal" [(ngModel)]="f.meta" (ngModelChange)="invalidarComprobacion()" /></label>
<label>Regla <select [(ngModel)]="f.regla" (ngModelChange)="invalidarComprobacion()"><option value="">Seleccionar regla</option><option value="acumulativa">Suma de aportes</option><option value="valor_final">Último valor</option></select></label>
@for(m of nombresMes;track m;let n=$index){<label>{{m}} <input inputmode="decimal" [(ngModel)]="f.meses[n]" (ngModelChange)="invalidarComprobacion()" /></label>}
<p>Cargo en origen: {{f.responsable}}</p><label>Cuenta responsable <select [(ngModel)]="f.cuenta"><option [ngValue]="null">Seleccionar responsable</option>@for(r of responsables();track r.emisor+r.sujeto){<option [ngValue]="r">{{r.sujeto}}</option>}</select></label>
<label>Inicio <input type="date" [(ngModel)]="f.inicio" /></label><label>Fin <input type="date" [(ngModel)]="f.fin" /></label>
</fieldset></details>}
<button type="button" [disabled]="ocupado()" (click)="revisar()">Comprobar códigos, actividades y metas</button>
@if(comprobacion(); as incidencias){<div role="status"><p>Comprobación de códigos, actividades y metas: {{incidencias.length}} incidencias. Vuelve a comprobar después de cada cambio; los demás campos se validan al confirmar.</p>@for(i of incidencias;track $index){<p>Fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}</div>}
<button type="button" class="button button-primary" [disabled]="ocupado()" (click)="confirmar(carga)">Confirmar todas las filas en el borrador</button>}}
</details>`})
export class RevisionExcelPoa {
  readonly url=input.required<string>(); readonly etag=input.required<string>();readonly responsables=input.required<Responsable[]>();readonly incorporada=output<void>();readonly datos=signal<Revision|null>(null);readonly error=signal('');readonly ocupado=signal(false);private http=inject(HttpClient);
  readonly nombresMes=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  readonly comprobacion=signal<IncidenciaFila[]|null>(null);
  propuestas:(Fila & {regla:string;cuenta:Responsable|null;inicio:string;fin:string})[]=[];
  private mostrar(r:Revision|null){this.propuestas=(r?.revision.filas??[]).map(f=>({...f,meses:[...f.meses],regla:'',cuenta:null,inicio:'',fin:''}));this.comprobacion.set(null);this.datos.set(r);}
  revisar(){this.comprobacion.set(revisarFilasExcel(this.propuestas));}
  invalidarComprobacion(){this.comprobacion.set(null);}
  constructor(){effect(cleanup=>{const url=this.url();this.mostrar(null);this.error.set('');const sub=this.http.get<Revision|null>(url+'/excel').subscribe({next:r=>this.mostrar(r),error:()=>this.error.set('No se pudo consultar la última revisión.')});cleanup(()=>sub.unsubscribe());});}
  private fallo(e:HttpErrorResponse){const detalles=Object.entries(e.error?.errors??{}).map(([campo,m])=>`${campo}: ${m}`).join('; ');this.error.set(detalles||e.error?.title||'No se pudo guardar. Comprueba el archivo y la versión del expediente.');this.ocupado.set(false);}
  cargar(file?:File){if(!file||this.ocupado())return;if(file.size>3000000){this.error.set('El límite por matriz es 3 MB.');return;}this.ocupado.set(true);this.error.set('');const target=this.url();this.http.post<Revision>(target+'/excel',file,{headers:{'If-Match':this.etag(),'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}}).subscribe({next:r=>{if(this.url()===target)this.mostrar(r);this.ocupado.set(false);},error:e=>this.fallo(e)});}
  confirmar(c:Revision){if(this.ocupado()||c.confirmada)return;this.error.set('');this.ocupado.set(true);const target=this.url();const filas=this.propuestas.map(({cuenta,...f})=>({...f,responsable:cuenta,meses:f.meses.map(v=>v?.trim().replace(',','.')||null),meta:f.meta.trim().replace(',','.')}));this.http.post(`${target}/excel/${c.id}/confirmar`,{filas},{headers:{'If-Match':this.etag()}}).subscribe({next:()=>{this.ocupado.set(false);if(this.url()===target){this.mostrar({...c,confirmada:true});this.incorporada.emit();}},error:e=>this.fallo(e)});}
}
