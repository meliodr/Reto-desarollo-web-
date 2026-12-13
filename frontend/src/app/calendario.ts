import { Component, effect, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Session } from './auth/session';

interface Trimestre {
  id: string; periodo: string; zona: string; feriados: string[]; apertura: string; inicioCierre: string;
  limiteEntrega: string; inicioSolicitudes: string; limiteSolicitudes: string; aprobado: boolean;
}
@Component({imports:[FormsModule], template:`
  <h1>Calendario institucional</h1>
  <p>Consulta las fechas de evaluación, entrega y solicitudes. Solo un calendario aprobado habilita las entregas.</p>
  @if (session.active()?.rol === 'AdministradorInstitucional') {
    <form class="panel form-section-body" #form="ngForm" (ngSubmit)="proponer()">
      <h2>Proponer un trimestre</h2>
      <label>Primer día del trimestre <input type="date" required name="periodo" [(ngModel)]="periodo"></label>
      <label>Zona horaria institucional <input required name="zona" placeholder="America/Santo_Domingo" [(ngModel)]="zona"></label>
      <label>Feriados del trimestre (AAAA-MM-DD, separados por coma) <input name="feriados" [(ngModel)]="feriados"></label>
      <p>Escribe cada límite con su desplazamiento horario, por ejemplo 2026-03-21T16:00:00-04:00.</p>
      <label>Límite de entrega <input required name="entrega" [(ngModel)]="entrega"></label>
      <label>Inicio de solicitudes <input required name="inicio" [(ngModel)]="inicio"></label>
      <label>Límite de solicitudes <input required name="limite" [(ngModel)]="limite"></label>
      <button class="button button-primary" [disabled]="!form.valid || ocupado()">Guardar propuesta</button>
    </form>
  }
  @if (error()) { <p role="alert">{{error()}}</p> }
  @if (filas(); as items) {
    @for (t of items; track t.id) { <section class="panel form-section-body">
      <h2>Trimestre del {{t.periodo}} · {{t.aprobado ? 'Aprobado' : 'Propuesto'}}</h2>
      <p>Evaluación desde {{t.apertura}} · Fase de cierre desde {{t.inicioCierre}}.</p>
      <p>Entrega hasta {{local(t.limiteEntrega,t.zona)}}. Solicitudes: {{local(t.inicioSolicitudes,t.zona)}} a {{local(t.limiteSolicitudes,t.zona)}} ({{t.zona}}).</p>
      <p>Feriados: {{t.feriados.join(', ') || 'Ninguno registrado'}}.</p>
      @if (!t.aprobado && session.active()?.rol === 'SuperAdministrador') { <button class="button button-secondary" [disabled]="ocupado()" (click)="aprobar(t.id)">Aprobar trimestre</button> }
    </section> } @empty { <p>No hay calendarios registrados para esta institución.</p> }
  }
`})
export class Calendario {
  readonly session=inject(Session); private readonly http=inject(HttpClient);
  readonly filas=signal<Trimestre[]|null>(null); readonly error=signal(''); readonly ocupado=signal(false); private readonly revision=signal(0);
  periodo=''; zona=''; feriados=''; entrega=''; inicio=''; limite='';
  constructor(){effect(cleanup=>{const active=this.session.active();this.revision();this.filas.set(null);if(!active)return;const sub=this.http.get<Trimestre[]>('/api/v1/calendario').subscribe({next:rows=>this.filas.set(rows),error:()=>this.error.set('No se pudo consultar el calendario.')});cleanup(()=>sub.unsubscribe());});}
  local(value:string,zone:string){return new Intl.DateTimeFormat('es-DO',{timeZone:zone,dateStyle:'medium',timeStyle:'long'}).format(new Date(value));}
  proponer(){const fechas=[this.entrega,this.inicio,this.limite];if(fechas.some(v=>!/(?:Z|[+-]\d\d:\d\d)$/.test(v))){this.error.set('Incluye el desplazamiento horario en los tres límites.');return;}this.enviar('',{periodo:this.periodo,zona:this.zona,feriados:this.feriados.split(',').map(v=>v.trim()).filter(Boolean),limiteEntrega:this.entrega,inicioSolicitudes:this.inicio,limiteSolicitudes:this.limite});}
  aprobar(id:string){this.enviar('/'+id+'/aprobacion',{});}
  private enviar(path:string,body:object){if(this.ocupado())return;this.ocupado.set(true);this.error.set('');this.http.post('/api/v1/calendario'+path,body).subscribe({next:()=>{this.ocupado.set(false);this.revision.update(v=>v+1);},error:(e:HttpErrorResponse)=>{this.ocupado.set(false);this.error.set(e.error?.title ?? 'No se confirmó el cambio. Consulta el calendario antes de reintentar.');}});}
}
