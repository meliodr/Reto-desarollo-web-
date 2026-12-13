import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { Session } from '../auth/session';

interface Plan {
  plan:{anio:number;estado:string};
  productos:{id:string;nombre:string;estado:string;versionId:string|null}[];
  composiciones:{versionId:string;estado:string}[];
}
interface Expediente {
  id:string;poa_id:string;producto:string;estado:string;anio_destino:number;fecha:string;sujeto:string;
  solicitud:Record<string,string>;decisiones:{estado:string;fecha:string;motivo:string;sujeto:string}[];
}
@Component({imports:[RouterLink],template:`
  <a routerLink="/poas">Volver a los POA</a>
  <h1>Continuidad entre años</h1>
  @if(error()){<p role="alert" class="notice notice-error">{{error()}}</p>}
  @if(mensaje()){<p role="status">{{mensaje()}}</p>}
  @if(datos();as d){
    <a [routerLink]="['/poas',id]">Programar el POA {{d.plan.anio}}</a>
    @if(rol==='ResponsableArea' && oficiales().length){
      <form class="panel" (submit)="enviar($event)"><h2>Solicitar continuidad para {{d.plan.anio+1}}</h2>
        <label>Producto de origen<select name="productoId" required><option value="">Elegir producto</option>@for(p of oficiales();track p.id){<option [value]="p.id">{{p.nombre}}</option>}</select></label>
        <label>Ventana trimestral<select name="periodo">@for(m of ['01','04','07','10'];track m){<option [value]="d.plan.anio+'-'+m+'-01'">Trimestre {{$index+1}}</option>}</select></label>
        @for(c of campos;track c[0]){<label>{{c[1]}}<textarea required maxlength="2000" [name]="c[0]"></textarea></label>}
        <button class="button button-primary" [disabled]="ocupado()">Solicitar continuidad</button>
      </form>
    }
    <h2>Solicitudes y autorizaciones</h2>
    @for(e of registros();track e.id){<article class="panel"><h3>{{e.producto}} · {{e.estado}}</h3>
      <a [routerLink]="['/poas',e.poa_id]">Origen: POA {{e.anio_destino-1}}</a> · Destino: {{e.anio_destino}}
      <p>Solicitado por {{e.sujeto}} · {{e.fecha}}</p>
      @for(c of campos;track c[0]){<p>{{c[1]}}: {{e.solicitud[c[0]]}}</p>}
      @for(acto of e.decisiones;track $index){<p>{{acto.estado}} · {{acto.sujeto}} · {{acto.fecha}} · {{acto.motivo}}</p>}
      @if(e.estado==='solicitada' || (e.estado==='autorizada' && e.anio_destino===d.plan.anio && rol==='ResponsableArea')){
        <form (submit)="enviar($event,e)">
        @if(e.estado==='autorizada'){
          <p>Programa primero el trabajo pendiente con una meta explícita. Vincularlo no lo aprueba.</p>
          <input type="hidden" name="accion" value="vincular"><label>Producto en borrador<select required name="productoDestino"><option value="">Seleccionar</option>@for(p of d.productos;track p.id){@if(p.estado==='borrador'){<option [value]="p.id">{{p.nombre}}</option>}}</select></label>
        } @else if(rol==='ResponsableArea'){<input type="hidden" name="accion" value="retirar">Retirar solicitud}
        @else {<label>Resolución<select required name="accion"><option value="">Elegir decisión</option><option value="autorizar">Autorizar</option><option value="rechazar">Rechazar</option></select></label>}
        <label>Motivo de la decisión<textarea required name="motivo" maxlength="2000"></textarea></label>
        <button class="button button-primary" [disabled]="ocupado()">Guardar decisión</button></form>
      }
    </article>} @empty {<p>No hay solicitudes de continuidad para este POA.</p>}
  }
`,styles:['form,label{display:grid;gap:.5rem}form,article{margin-block:1rem}textarea,select{font:inherit;max-width:100%;padding:.5rem}article{overflow-wrap:anywhere}']})
export class PoaContinuidad {
  private http=inject(HttpClient);
  readonly id=inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  readonly rol=inject(Session).active()?.rol;
  readonly campos=[['ejecucion','Estado de ejecución'],['completadas','Actividades completadas'],['pendientes','Actividades pendientes'],['metas','Metas pendientes'],['evidencias','Evidencias'],['motivo','Justificación'],['respaldo','Respaldo de la decisión institucional previa']];
  readonly datos=signal<Plan|null>(null);readonly registros=signal<Expediente[]>([]);
  readonly ocupado=signal(false);readonly error=signal('');readonly mensaje=signal('');
  constructor(){this.cargar();}
  oficiales(){const d=this.datos();return d?.productos.filter(p=>d.composiciones.some(c=>c.versionId===p.versionId && c.estado==='publicada'))??[];}
  cargar(){const url='/api/v1/poas/'+encodeURIComponent(this.id);forkJoin({plan:this.http.get<Plan>(url+'/programacion'),lista:this.http.get<Expediente[]>(url+'/continuidades')}).subscribe({next:r=>{this.datos.set(r.plan);this.registros.set(r.lista);this.ocupado.set(false);},error:()=>{this.error.set('No se pudo actualizar el expediente.');this.ocupado.set(false);}});}
  enviar(event:Event,e?:Expediente){event.preventDefault();const form=event.target as HTMLFormElement;if(this.ocupado()||!form.reportValidity())return;
    const url='/api/v1/poas/'+encodeURIComponent(e?.poa_id??this.id)+'/continuidades'+(e?'/'+e.id+'/decision':'');
    this.ocupado.set(true);this.error.set('');this.mensaje.set('');const body:Record<string,string>={};new FormData(form).forEach((v,k)=>body[k]=String(v).trim());
    this.http.post(url,body).subscribe({next:()=>{form.reset();this.mensaje.set('Expediente actualizado.');this.cargar();},error:()=>{this.ocupado.set(false);this.error.set('No se guardó. Revisa la ventana, tu asignación, el estado y las metas del producto.');}});
  }
}
