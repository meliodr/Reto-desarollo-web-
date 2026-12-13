import {Component, inject, input, output, signal} from '@angular/core';
import {HttpClient, HttpErrorResponse} from '@angular/common/http';
interface Elemento { id:string; padre:string|null; tipo:string; nombre:string; estado:string; metaHistorica:number|null; resultadoHistorico:number|null; decision:string|null; nuevo:string|null }
interface Propuesta {versionOrigenId:string; elementos:Elemento[]}
@Component({selector:'app-pei-sucesion',template:`
<section class="panel form-section"><h2>Continuidad del PEI anterior</h2>
<p>Consulta los resultados antes de seleccionar qué incorporar. Ninguna meta ni medición se traslada automáticamente.</p>
<button type="button" (click)="consultar()" [disabled]="busy()">Consultar propuesta</button>
@if (aviso()){<p role="status">{{aviso()}}</p>} @if (error()){<p role="alert">{{error()}}</p>}
@if (datos(); as d){<p>Versión de origen: {{d.versionOrigenId}}</p>
@for(e of d.elementos;track e.id){<details><summary>{{e.tipo}} · {{e.nombre}} · {{e.estado==='sin_verificacion'?'sin verificación final':e.estado}}</summary>
@if(e.padre){<p>Depende de: {{nombrePadre(e.padre)}}</p>}
@if(e.tipo==='indicador'){<p>Meta histórica: {{e.metaHistorica ?? 'sin definir'}} · Resultado final validado: {{e.resultadoHistorico ?? 'sin verificar'}}</p>}
@if(e.decision){<p>Decisión registrada: {{e.decision}}. @if(e.nuevo){Elemento en el sucesor: {{e.nuevo}}}</p>}
@else{<fieldset [disabled]="busy()"><label>Decisión <select #accion (change)="0"><option value="">Seleccionar</option><option value="conservar">Conservar</option><option value="incorporar">Incorporar</option><option value="ajustar">Ajustar</option><option value="descartar">Descartar</option></select></label>
<label [hidden]="accion.value!=='ajustar'">Nombre ajustado <input #nombre maxlength="200" [value]="e.nombre"></label>
<label [hidden]="e.tipo!=='indicador' || accion.value==='descartar'">Nueva meta (opcional) <input #meta type="number" step="0.0001"></label>
<button type="button" [disabled]="!accion.value" (click)="decidir(d,e,accion.value,nombre.value,meta.value)">Registrar decisión</button></fieldset>}</details>}}</section>`})
export class PeiSucesion {
 readonly id=input.required<string>(); readonly cambio=output<void>(); private http=inject(HttpClient);
 readonly busy=signal(false);readonly error=signal('');readonly aviso=signal('');readonly datos=signal<Propuesta|null>(null);
 nombrePadre(id:string){return this.datos()?.elementos.find(e=>e.id===id)?.nombre}
 private url(){return `/api/v1/peis/${this.id()}/propuesta-sucesion`}
 consultar(){this.busy.set(true);this.error.set('');this.http.get<Propuesta|null>(this.url()).subscribe({next:p=>{this.datos.set(p);this.aviso.set(p?'':'Sin PEI anterior concluido para este expediente.');this.busy.set(false)},error:e=>this.fallo(e)})}
 decidir(d:Propuesta,e:Elemento,accion:string,nombre:string,meta:string){this.busy.set(true);this.error.set('');this.http.post(this.url(),{versionOrigenId:d.versionOrigenId,elemento:e.id,tipo:e.tipo,accion,nombre,metaNueva:e.tipo==='indicador' && accion!=='descartar' && meta!==''?Number(meta):null}).subscribe({next:()=>{this.cambio.emit();this.consultar()},error:e=>this.fallo(e)})}
 private fallo(e:HttpErrorResponse){this.busy.set(false);this.error.set(typeof e.error==='string'?e.error:'No se pudo completar la operación. Consulta otra vez antes de reintentar.')}
}
