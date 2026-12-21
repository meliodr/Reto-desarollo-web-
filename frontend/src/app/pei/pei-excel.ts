import {Component,inject,input,signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {HttpClient,HttpErrorResponse} from '@angular/common/http';
interface Item {fila:number;eje:string;codigo:string;nombre:string;resultado:string;indicador:string;linea:string}
interface Revision {id:string;confirmada:boolean;revision:{objetivos:Item[];incidencias:{fila:number;campo:string;causa:string}[]}}
@Component({selector:'app-pei-excel',imports:[FormsModule],template:`<section class="panel form-section"><h2>Cargar matriz estratégica Excel</h2><p>Revisa todas las filas antes de incorporarlas al borrador. La aprobación ordinaria sigue pendiente.</p><label>Matriz PEI (.xlsx) <input type="file" accept=".xlsx" [disabled]="busy()" (change)="upload($event)" /></label>@if(error()){<p role="alert">{{error()}}</p>} @if(data();as r){<p>{{r.revision.objetivos.length}} objetivos · {{r.revision.incidencias.length}} incidencias</p>@if(r.confirmada){<p role="status">Matriz incorporada al borrador.</p>}@else{@for(i of r.revision.incidencias;track $index){<p>Fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}@for(o of items;track o.fila){<details><summary>Fila {{o.fila}} · {{o.eje}} / {{o.codigo}}</summary><fieldset [disabled]="busy()"><label>Eje<input [(ngModel)]="o.eje" /></label><label>Código<input [(ngModel)]="o.codigo" /></label><label>Objetivo<textarea [(ngModel)]="o.nombre"></textarea></label><label>Resultado esperado<textarea [(ngModel)]="o.resultado"></textarea></label><label>Indicador<textarea [(ngModel)]="o.indicador"></textarea></label><label>Línea de acción<textarea [(ngModel)]="o.linea"></textarea></label></fieldset></details>}<button type="button" [disabled]="busy()" (click)="confirm(r)">Confirmar todas las filas</button>}}</section>`})
export class PeiExcel {
 readonly peiId=input.required<string>(); private http=inject(HttpClient); readonly data=signal<Revision|null>(null);readonly error=signal('');readonly busy=signal(false);items:Item[]=[];
 ngOnChanges(){this.load()}
 private load(){this.http.get<Revision|null>(`/api/v1/peis/${this.peiId()}/excel`).subscribe({next:r=>this.show(r),error:()=>this.error.set('No se pudo consultar la revisión.')})}
 private show(r:Revision|null){this.data.set(r);this.items=(r?.revision.objetivos??[]).map(x=>({...x}))}
 upload(event:Event){const file=(event.target as HTMLInputElement).files?.[0];if(!file)return;if(file.size>3000000){this.error.set('El límite por archivo es 3 MB.');return}this.busy.set(true);this.error.set('');this.http.post<Revision>(`/api/v1/peis/${this.peiId()}/excel`,file,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}}).subscribe({next:r=>{this.show(r);this.busy.set(false)},error:e=>this.fail(e)})}
 confirm(r:Revision){this.busy.set(true);this.error.set('');this.http.post(`/api/v1/peis/${this.peiId()}/excel/${r.id}/confirmar`,{objetivos:this.items}).subscribe({next:()=>{this.show({...r,confirmada:true});this.busy.set(false)},error:e=>this.fail(e)})}
 private fail(e:HttpErrorResponse){
   const detalles = Object.entries(e.error?.errors ?? {}).map(([campo, mensajes]) =>
     [campo, ...(Array.isArray(mensajes) ? mensajes : [mensajes])].join(' · '));
   this.error.set(detalles.join(' ') || e.error?.title || 'No se pudo guardar.');
   this.busy.set(false);
 }
}
