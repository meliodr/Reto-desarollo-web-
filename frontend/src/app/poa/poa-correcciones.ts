import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Session } from '../auth/session';
import { BorradorRecuperado, FormularioConservado } from '../auth/borradores-memoria';

interface Evento { expediente:string; paso:number; accion:string; detalle:string; sujeto:string; fecha:string; campo?:string|null; valor?:string|null }
interface Grupo { id:string; eventos:Evento[]; acciones:string[]; campo?:string|null; valor?:string|null }
@Component({selector:'app-poa-correcciones',imports:[DatePipe,FormularioConservado,BorradorRecuperado],template:`
<details (toggle)="alAbrir(panel.open)" #panel><summary>Correcciones de la evidencia</summary>
  @if(error()){<p role="alert">{{error()}}</p>}
  @if(listo()){
    @for(grupo of expedientes();track grupo.id){<h4>Expediente {{grupo.id}}</h4><ol>
      @for(e of grupo.eventos;track e.paso){<li>{{nombres[e.accion]}} · {{e.fecha | date:'dd/MM/yyyy, HH:mm'}} · {{e.sujeto}}: {{e.detalle}} @if(e.campo){· {{e.campo}} = {{e.valor}}}</li>}
    </ol>
    @if(grupo.acciones.length){<form [conservar]="url() + '/' + grupo.id" #copia="conservado" (submit)="enviar($event,grupo.id,grupo)"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Decisión<select name="accion">@for(a of grupo.acciones;track a){<option [value]="a">{{nombres[a]}}</option>}</select></label>
      <label>{{grupo.acciones[0]==='corregir'?'Motivo de la corrección':'Motivo de la decisión'}}<textarea name="detalle" required maxlength="2048"></textarea></label><button class="button button-secondary" [disabled]="ocupado()">Guardar en el expediente</button></form>}
    } @empty {<p>No hay expedientes de corrección para esta evidencia.</p>}
    @if(!cerrado() && rol()==='ResponsableArea'){<form [conservar]="url() + '/nueva'" #copia="conservado" (submit)="enviar($event,null,null)"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Campo autorizado<select name="campo"><option value="referencia">Referencia</option><option value="tipo">Tipo de soporte (sin archivo)</option></select></label><label>Valor corregido<input name="valor" required maxlength="2048"></label><label>Justificación<textarea required maxlength="2048" name="detalle"></textarea></label><button class="button button-secondary" [disabled]="ocupado()">Solicitar corrección delimitada</button></form>}
  } @else if(!ocupado() && error()){<button type="button" class="button button-secondary" (click)="consultar()">Volver a consultar</button>}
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
      return {id,eventos,acciones,campo:eventos[0].campo,valor:eventos[0].valor};});
  });
  alAbrir(abierto:boolean){if(abierto && !this.ocupado())this.consultar();}
  consultar(){this.ocupado.set(true);this.listo.set(false);this.error.set('');this.http.get<Evento[]>(this.url()).subscribe({next:ev=>{this.eventos.set(ev);this.listo.set(true);this.ocupado.set(false);},error:()=>{this.ocupado.set(false);this.error.set('No se pudo consultar el expediente.');}});}
  enviar(event:Event,expediente:string|null,grupo:Grupo|null){event.preventDefault();const form=event.target as HTMLFormElement;if(this.ocupado()||!form.reportValidity())return;
    const datos=new FormData(form);const accion=String(datos.get('accion')??'solicitar');const campo=accion==='corregir'?grupo?.campo:accion==='solicitar'?String(datos.get('campo')??'referencia'):null;const valor=accion==='corregir'?grupo?.valor:accion==='solicitar'?String(datos.get('valor')??'').trim():null;
    this.ocupado.set(true);this.error.set('');this.http.post(this.url(),{expediente,accion,detalle:String(datos.get('detalle')??'').trim(),...(campo&&valor?{campo,valor}:{})}).subscribe({next:()=>{form.reset();this.consultar();this.cambioGuardado.emit();},error:(err:HttpErrorResponse)=>{this.ocupado.set(false);this.error.set(err.error?.title??'No se guardó la operación.');}});}
}
