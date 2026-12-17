import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Session } from '../auth/session';

interface Evento { expediente:string; paso:number; accion:string; detalle:string; sujeto:string; fecha:string }
@Component({selector:'app-poa-correcciones',imports:[DatePipe],template:`
<details (toggle)="alAbrir(panel.open)" #panel><summary>Correcciones de la evidencia</summary>
  @if(error()){<p role="alert">{{error()}}</p>}
  @if(listo()){
    @for(grupo of expedientes();track grupo.id){<h4>Expediente {{grupo.id}}</h4><ol>
      @for(e of grupo.eventos;track e.paso){<li>{{nombres[e.accion]}} · {{e.fecha | date:'dd/MM/yyyy, HH:mm'}} · {{e.sujeto}}: {{e.detalle}}</li>}
    </ol>
    @if(grupo.acciones.length){<form (submit)="enviar($event,grupo.id)"><label>Decisión<select name="accion">@for(a of grupo.acciones;track a){<option [value]="a">{{nombres[a]}}</option>}</select></label>
      <label>{{grupo.acciones[0]==='corregir'?'Referencia corregida':'Motivo de la decisión'}}<textarea name="detalle" required maxlength="2048"></textarea></label><button [disabled]="ocupado()">Guardar en el expediente</button></form>}
    } @empty {<p>No hay expedientes de corrección para esta evidencia.</p>}
    @if(!cerrado() && rol()==='ResponsableArea'){<form (submit)="enviar($event,null)"><label>Cambio solicitado y justificación<textarea required maxlength="2048" name="detalle"></textarea></label><button [disabled]="ocupado()">Solicitar corrección de la referencia</button></form>}
  } @else if(!ocupado() && error()){<button (click)="consultar()">Volver a consultar</button>}
</details>`})
export class PoaCorrecciones {
  readonly cambioGuardado=output<void>();
  readonly url=input.required<string>(); readonly cerrado=input.required<boolean>();
  private readonly http=inject(HttpClient); private readonly sesion=inject(Session);
  readonly rol=computed(()=>this.sesion.active()?.rol); readonly eventos=signal<Evento[]>([]);
  readonly listo=signal(false); readonly ocupado=signal(false); readonly error=signal('');
  readonly nombres:Record<string,string>={solicitar:'Solicitar corrección',remitir:'Remitir a Planificación',denegar:'Denegar',autorizar:'Autorizar corrección',corregir:'Presentar referencia corregida',validar:'Validar corrección',observar:'Observar corrección'};
  readonly expedientes=computed(()=>{
    const grupos=new Map<string,Evento[]>();
    for(const e of this.eventos()){const grupo=grupos.get(e.expediente)??[];grupo.push(e);grupos.set(e.expediente,grupo);}
    return Array.from(grupos,([id,eventos])=>{const ultima=eventos[eventos.length-1].accion,r=this.rol();
      const acciones=ultima==='solicitar' && r==='DirectorArea'?['remitir','denegar']:ultima==='remitir' && ['AnalistaPlanificacion','Planificador','DirectorPlanificacion'].includes(r??'')?['autorizar','denegar']:ultima==='autorizar' && r==='ResponsableArea'?['corregir']:ultima==='corregir' && ['DirectorArea','DirectorPlanificacion'].includes(r??'')?['validar','observar']:[];
      return {id,eventos,acciones};});
  });
  alAbrir(abierto:boolean){if(abierto && !this.ocupado())this.consultar();}
  consultar(){this.ocupado.set(true);this.listo.set(false);this.error.set('');this.http.get<Evento[]>(this.url()).subscribe({next:ev=>{this.eventos.set(ev);this.listo.set(true);this.ocupado.set(false);},error:()=>{this.ocupado.set(false);this.error.set('No se pudo consultar el expediente.');}});}
  enviar(event:Event,expediente:string|null){event.preventDefault();const form=event.target as HTMLFormElement;if(this.ocupado()||!form.reportValidity())return;
    const datos=new FormData(form);this.ocupado.set(true);this.error.set('');this.http.post(this.url(),{expediente,accion:datos.get('accion')??'solicitar',detalle:String(datos.get('detalle')??'').trim()}).subscribe({next:()=>{form.reset();this.consultar();this.cambioGuardado.emit();},error:(err:HttpErrorResponse)=>{this.ocupado.set(false);this.error.set(err.error?.title??'No se guardó la operación.');}});}
}
