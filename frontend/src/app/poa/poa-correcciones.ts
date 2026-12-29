import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild, ElementRef } from '@angular/core';
import { Session } from '../auth/session';
import { BorradorRecuperado, FormularioConservado } from '../auth/borradores-memoria';

interface Evento { puedeRetirar?:boolean; expediente:string; paso:number; accion:string; detalle:string; sujeto:string; fecha:string; campo?:string|null; valor?:string|null }
interface Grupo { id:string; eventos:Evento[]; acciones:string[]; campo?:string|null; valor?:string|null }
@Component({selector:'app-poa-correcciones',imports:[DatePipe,FormularioConservado,BorradorRecuperado],
styles: [`
  details, form, label { min-width: 0; overflow-wrap: anywhere; }
  form { display: grid; gap: 1rem; margin-block-start: 1rem; }
  label { display: grid; gap: .45rem; font-weight: 600; }
  input, textarea, select {
    width: 100%; min-width: 0; min-height: 44px; padding: .7rem .8rem;
    border: 1px solid var(--control-border); border-radius: var(--radius-control);
    background: var(--surface); color: var(--ink); font: inherit; font-weight: 400;
  }
  textarea { min-height: 6rem; resize: vertical; }
  h4 { margin: 1rem 0 .25rem; }
  ol { padding-inline-start: 1.3rem; }
  li + li { margin-block-start: 1rem; }
  small { display: block; font-size: .875rem; color: var(--muted); }
  button { justify-self: start; }
  button[aria-disabled="true"] { opacity: .65; cursor: progress; }
  .feedback:empty { margin: 0; }
`],
template:`
<details (toggle)="alAbrir(panel.open)" #panel><summary #titulo>Correcciones de la evidencia</summary>
  <p class="feedback" role="status" aria-atomic="true">{{ progreso() }}</p>
  <p class="feedback" role="alert" aria-atomic="true">{{ error() }}</p>
  @if (requiereConsulta() || (!listo() && error())) {
    <button type="button" class="button button-secondary" [disabled]="ocupado()" (click)="volverAConsultar()">Volver a consultar</button>
  }
  @if(listo()){
    @for(grupo of expedientes();track grupo.id){
      <h4>Corrección {{ $index + 1 }}</h4>
      <small>Expediente {{grupo.id}}</small>
      <ol>
      @for(e of grupo.eventos;track e.paso){
        <li><strong>{{actos[e.accion]}}</strong> · {{e.fecha | date:'dd/MM/yyyy, HH:mm'}}
          <div>{{e.detalle}}</div>
          @if (e.campo) { <div>{{e.campo}} = {{e.valor}}</div> }
          <small>Autor · {{e.sujeto}}</small>
        </li>
      }
    </ol>
    @if(grupo.puedeRetirar){
      <form [conservar]="url() + '/' + grupo.id + '/retirada'" #retiro="conservado" (submit)="enviar($event,grupo.id,grupo)">
        <sisplan-borrador-recuperado [de]="retiro" (descartar)="retiro.descartar()" />
        <input type="hidden" name="accion" value="retirar">
        <label>Motivo de la retirada<textarea name="detalle" required maxlength="2048"></textarea></label>
        <button class="button button-secondary" [attr.aria-disabled]="(ocupado() || requiereConsulta()) ? true : null">Retirar solicitud de corrección</button>
      </form>
    }
    @if(grupo.acciones.length){<form [conservar]="url() + '/' + grupo.id" #copia="conservado" (submit)="enviar($event,grupo.id,grupo)"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Decisión<select name="accion">@for(a of grupo.acciones;track a){<option [value]="a">{{nombres[a]}}</option>}</select></label>
      <label>{{grupo.acciones[0]==='corregir'?'Motivo de la corrección':'Motivo de la decisión'}}<textarea name="detalle" required maxlength="2048"></textarea></label><button class="button button-secondary" [attr.aria-disabled]="(ocupado() || requiereConsulta()) ? true : null">Guardar en el expediente</button></form>}
    } @empty {<p>No hay expedientes de corrección para esta evidencia.</p>}
    @if(!cerrado() && !hayAbierta() && rol()==='ResponsableArea'){<form [conservar]="url() + '/nueva'" #copia="conservado" (submit)="enviar($event,null,null)"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Campo autorizado<select name="campo"><option value="referencia">Referencia</option><option value="tipo">Tipo de soporte (sin archivo)</option></select></label><label>Valor corregido<input name="valor" required maxlength="2048"></label><label>Justificación<textarea required maxlength="2048" name="detalle"></textarea></label><button class="button button-secondary" [attr.aria-disabled]="(ocupado() || requiereConsulta()) ? true : null">Solicitar corrección delimitada</button></form>}
  }
</details>`})
export class PoaCorrecciones {
  readonly cambioGuardado=output<void>();
  readonly url=input.required<string>(); readonly cerrado=input.required<boolean>();
  private readonly http=inject(HttpClient); private readonly sesion=inject(Session);
  readonly rol=computed(()=>this.sesion.active()?.rol); readonly eventos=signal<Evento[]>([]);
  private readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly progreso = signal('');
  readonly requiereConsulta = signal(false);
  readonly listo=signal(false); readonly ocupado=signal(false); readonly error=signal('');
  readonly actos:Record<string,string>={
    solicitar:'Solicitud presentada', retirar:'Solicitud retirada', remitir:'Remitida a Planificación',
    autorizar:'Corrección autorizada', denegar:'Solicitud denegada', corregir:'Corrección presentada',
    validar:'Corrección validada', observar:'Corrección observada',
  };
  readonly nombres:Record<string,string>={retirar:'Solicitud retirada',solicitar:'Solicitar corrección',remitir:'Remitir a Planificación',denegar:'Denegar',autorizar:'Autorizar corrección',corregir:'Presentar referencia corregida',validar:'Validar corrección',observar:'Observar corrección'};
  readonly expedientes=computed(()=>{
    const grupos=new Map<string,Evento[]>();
    for(const e of this.eventos()){const grupo=grupos.get(e.expediente)??[];grupo.push(e);grupos.set(e.expediente,grupo);}
    return Array.from(grupos,([id,eventos])=>{const ultima=eventos[eventos.length-1].accion,r=this.rol();
      const acciones=ultima==='solicitar' && r==='DirectorArea'?['remitir','denegar']:ultima==='remitir' && ['AnalistaPlanificacion','Planificador','DirectorPlanificacion'].includes(r??'')?['autorizar','denegar']:ultima==='autorizar' && r==='ResponsableArea'?['corregir']:ultima==='corregir' && ['DirectorArea','DirectorPlanificacion'].includes(r??'')?['validar','observar']:[];
      const puedeRetirar=r==='ResponsableArea' && ['solicitar','remitir'].includes(ultima) && eventos.at(-1)?.puedeRetirar===true;
      const abierta=['solicitar','remitir','autorizar','corregir'].includes(ultima);
      return {id,eventos,acciones,puedeRetirar,abierta,campo:eventos[0].campo,valor:eventos[0].valor};});
  });
  readonly hayAbierta=computed(()=>this.expedientes().some(g=>g.abierta));
  alAbrir(abierto:boolean){if(abierto && !this.ocupado())this.consultar();}
  volverAConsultar() {
    this.titulo()?.nativeElement.focus();
    this.consultar();
  }
  consultar(confirmacion = '') {
    if (this.ocupado() && !confirmacion) return;
    this.ocupado.set(true);
    this.error.set('');
    this.progreso.set('Consultando el historial de correcciones…');
    this.http.get<Evento[]>(this.url()).subscribe({
      next: eventos => {
        this.eventos.set(eventos);
        this.requiereConsulta.set(false);
        this.listo.set(true);
        this.ocupado.set(false);
        this.progreso.set(confirmacion);
      },
      error: () => {
        this.ocupado.set(false);
        if (!this.requiereConsulta()) this.listo.set(false);
        this.progreso.set('');
        this.error.set(confirmacion
          ? `${confirmacion} No se pudo actualizar el historial. Vuelve a consultarlo.`
          : 'No se pudo consultar el expediente.');
      },
    });
  }
  enviar(event:Event,expediente:string|null,grupo:Grupo|null){event.preventDefault();const form=event.target as HTMLFormElement;if(this.ocupado() || this.requiereConsulta() || !form.reportValidity())return;
    const datos=new FormData(form);const accion=String(datos.get('accion')??'solicitar');const campo=accion==='corregir'?grupo?.campo:accion==='solicitar'?String(datos.get('campo')??'referencia'):null;const valor=accion==='corregir'?grupo?.valor:accion==='solicitar'?String(datos.get('valor')??'').trim():null;
    if(accion==='retirar'){
      if(!this.expedientes().some(g=>g.id===expediente && g.puedeRetirar)) return;
      if(!String(datos.get('detalle')??'').trim()){this.error.set('Indica el motivo de la retirada.');return;}
      if(!window.confirm('¿Retirar esta solicitud de corrección? La evidencia y su historial se conservarán.'))return;
    }
    this.ocupado.set(true);
    this.error.set('');
    this.progreso.set(accion === 'retirar' ? 'Retirando la solicitud…' : 'Guardando en el expediente…');
    const detalle = String(datos.get('detalle') ?? '').trim();
    this.http.post(this.url(), { expediente, accion, detalle, ...(campo && valor ? { campo, valor } : {}) }).subscribe({
      next: () => {
        if (form.contains(form.ownerDocument.activeElement)) this.titulo()?.nativeElement.focus();
        form.reset();
        const confirmacion = accion === 'retirar' ? 'Solicitud de corrección retirada.' : 'Se guardó el cambio en el expediente.';
        this.consultar(confirmacion);
        this.cambioGuardado.emit();
      },
      error: (err: HttpErrorResponse) => {
        this.ocupado.set(false);
        this.progreso.set('');
        this.requiereConsulta.set(err.status === 0);
        this.error.set(err.status === 0
          ? 'No pudimos confirmar el envío. Consulta el historial antes de repetir la operación.'
          : err.error?.title ?? 'No se guardó la operación.');
      },
    });
  }
}
