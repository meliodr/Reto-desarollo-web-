import { Component, effect, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Session } from './auth/session';
import { BorradorRecuperado, conservarBorrador } from './auth/borradores-memoria';
import { CalendarioAgenda } from './calendario-agenda';

interface Trimestre {
  id: string; periodo: string; zona: string; feriados: string[]; apertura: string; inicioCierre: string;
  limiteEntrega: string; inicioSolicitudes: string; limiteSolicitudes: string; aprobado: boolean;
}
@Component({imports:[FormsModule,CalendarioAgenda,BorradorRecuperado], styleUrls:['./plan-detail.css','./calendario.css'], template:`
  <header class="page-heading"><div>
    <h1>Calendario institucional</h1>
    <p>Consulta las fechas de evaluación, entrega y solicitudes. Solo un calendario aprobado habilita las entregas.</p>
  </div></header>
  <app-calendario-agenda [revision]="revisionAgenda()" />
  <h2 class="calendario-seccion">Calendarios trimestrales</h2>
  @if (error()) { <p class="notice notice-error" role="alert">{{error()}}</p> }
  @if (mensaje()) { <p class="notice notice-success" role="status">{{mensaje()}}</p> }
  @if (filas(); as items) {
    @for (t of items; track t.id) { <section class="panel form-section form-section-body calendario-trimestre">
      <header><h2>Trimestre del {{t.periodo}}</h2><span class="badge-draft">{{t.aprobado ? 'Aprobado' : 'Propuesto'}}</span></header>
      <dl>
        <div><dt>Evaluación desde</dt><dd>{{t.apertura}}</dd></div>
        <div><dt>Fase de cierre desde</dt><dd>{{t.inicioCierre}}</dd></div>
        <div><dt>Límite de entrega</dt><dd>{{local(t.limiteEntrega,t.zona)}}</dd></div>
        <div><dt>Solicitudes</dt><dd>{{local(t.inicioSolicitudes,t.zona)}} a {{local(t.limiteSolicitudes,t.zona)}}</dd></div>
        <div><dt>Zona horaria</dt><dd>{{t.zona}}</dd></div>
        <div><dt>Feriados</dt><dd>{{t.feriados.join(', ') || 'Ninguno registrado'}}</dd></div>
      </dl>
      @if (!t.aprobado && session.active()?.rol === 'SuperAdministrador') { <button class="button button-secondary" [disabled]="ocupado()" (click)="aprobar(t.id)">Aprobar trimestre</button> }
    </section> } @empty { <div class="panel form-section-body"><p>No hay calendarios registrados para esta institución.</p></div> }
  } @else if (consultaFallida()) {
    <p class="notice notice-error" role="alert">No se pudo consultar el calendario.
      <button type="button" class="text-button" (click)="reintentar()">Reintentar</button></p>
  } @else { <p role="status">Consultando calendario…</p> }
  @if (session.active()?.rol === 'AdministradorInstitucional') {
    <sisplan-borrador-recuperado [de]="borrador" (descartar)="descartar()" />
    <form class="panel form-section form-section-body detail-fields" aria-labelledby="cal-ajuste-titulo" #form="ngForm" (ngSubmit)="proponer()">
      <h2 id="cal-ajuste-titulo">Ajustar un trimestre</h2>
      <div class="field"><label for="cal-periodo">Primer día del trimestre</label><input id="cal-periodo" type="date" required name="periodo" [(ngModel)]="periodo" /></div>
      <div class="field"><label for="cal-zona">Zona horaria institucional</label><input id="cal-zona" required name="zona" placeholder="America/Santo_Domingo" [(ngModel)]="zona" /></div>
      <div class="field calendario-ancho"><label for="cal-feriados">Feriados del trimestre</label><input id="cal-feriados" name="feriados" aria-describedby="cal-feriados-ayuda" [(ngModel)]="feriados" />
        <p id="cal-feriados-ayuda" class="field-hint">Usa AAAA-MM-DD y separa las fechas con comas.</p></div>
      <p id="cal-horas-ayuda" class="field-hint calendario-ancho">Incluye el desplazamiento horario en cada fecha, como en 2026-03-21T16:00:00-04:00.</p>
      <div class="field"><label for="cal-entrega">Límite de entrega</label><input id="cal-entrega" required name="entrega" aria-describedby="cal-horas-ayuda" [(ngModel)]="entrega" /></div>
      <div class="field"><label for="cal-inicio">Inicio de solicitudes</label><input id="cal-inicio" required name="inicio" aria-describedby="cal-horas-ayuda" [(ngModel)]="inicio" /></div>
      <div class="field"><label for="cal-limite">Límite de solicitudes</label><input id="cal-limite" required name="limite" aria-describedby="cal-horas-ayuda" [(ngModel)]="limite" /></div>
      <div class="calendario-ancho"><button class="button button-primary" [disabled]="!form.valid || ocupado()">Guardar ajuste</button></div>
    </form>
    <form class="panel form-section form-section-body detail-fields" aria-labelledby="cal-anual-titulo" #anualForm="ngForm" (ngSubmit)="proponerAnual()">
      <h2 id="cal-anual-titulo">Proponer calendario anual</h2>
      <div class="field"><label for="cal-anio">Año</label><input id="cal-anio" type="number" min="2000" max="9998" required name="anio" [(ngModel)]="anio" (ngModelChange)="prepararTrimestres()" /></div>
      <div class="field"><label for="cal-anual-zona">Zona horaria institucional</label><input id="cal-anual-zona" required name="zona" [(ngModel)]="zona" /></div>
      <p id="cal-anual-horas" class="field-hint calendario-ancho">Incluye el desplazamiento horario en cada fecha, como en 2026-03-21T16:00:00-04:00.</p>
      @for (q of trimestres; track $index) {
        <fieldset class="calendario-ancho calendario-propuesta"><legend>Trimestre {{ $index + 1 }} · {{q.periodo}}</legend>
          <label>Feriados (AAAA-MM-DD, separados por coma)<input [name]="'feriados'+$index" [(ngModel)]="q.feriados" /></label>
          <label>Límite de entrega<input required aria-describedby="cal-anual-horas" [name]="'entrega'+$index" [(ngModel)]="q.limiteEntrega" /></label>
          <label>Inicio de solicitudes<input required aria-describedby="cal-anual-horas" [name]="'inicio'+$index" [(ngModel)]="q.inicioSolicitudes" /></label>
          <label>Límite de solicitudes<input required aria-describedby="cal-anual-horas" [name]="'limite'+$index" [(ngModel)]="q.limiteSolicitudes" /></label>
        </fieldset>
      }
      <div class="calendario-ancho"><button class="button button-primary" [disabled]="!anualForm.valid || ocupado()">Proponer los cuatro trimestres</button></div>
    </form>
  }
`})
export class Calendario {
  readonly session=inject(Session); private readonly http=inject(HttpClient);
  readonly filas=signal<Trimestre[]|null>(null); readonly error=signal(''); readonly mensaje=signal(''); readonly consultaFallida=signal(false); readonly ocupado=signal(false); private readonly revision=signal(0); readonly revisionAgenda=this.revision.asReadonly();
  periodo=''; zona=''; feriados=''; entrega=''; inicio=''; limite=''; anio=new Date().getFullYear();
  trimestres = this.crearTrimestres();
  private crearTrimestres(){return [1,4,7,10].map(mes=>({periodo:`${this.anio}-${String(mes).padStart(2,'0')}-01`,feriados:'',limiteEntrega:'',inicioSolicitudes:'',limiteSolicitudes:''}));}
  /** Al corregir el año cambian los períodos, no lo que la persona ya escribió en cada trimestre. */
  prepararTrimestres(){if(!Number.isInteger(this.anio))return;this.crearTrimestres().forEach((nuevo,i)=>this.trimestres[i].periodo=nuevo.periodo);}
  private ajuste(){return {periodo:this.periodo,feriados:this.feriados,entrega:this.entrega,inicio:this.inicio,limite:this.limite};}
  readonly borrador=conservarBorrador({
    nombre:()=>'calendario', enCurso:()=>this.ocupado(),
    leer:()=>({...this.ajuste(),zona:this.zona,anio:this.anio,trimestres:this.trimestres.map(t=>({...t}))}),
    restaurar:previo=>Object.assign(this,previo),
  });
  descartar(){this.zona='';this.limpiarAjuste();this.limpiarAnual();this.borrador.limpiar();}
  private limpiarAjuste(){this.periodo=this.feriados=this.entrega=this.inicio=this.limite='';}
  private limpiarAnual(){this.anio=new Date().getFullYear();this.trimestres=this.crearTrimestres();}
  /** Solo se limpia la versión enviada. La zona horaria se comparte entre los dos formularios. */
  private alConfirmar(anual: boolean) {
    const version = () => JSON.stringify([this.zona, anual ? [this.anio, this.trimestres] : this.ajuste()]);
    const enviada = version();
    return () => {
      if (version() !== enviada) return;
      if (anual) this.limpiarAnual();
      else this.limpiarAjuste();
      const queda = anual
        ? Object.values(this.ajuste()).some(Boolean)
        : this.anio !== new Date().getFullYear() ||
          this.trimestres.some(t => t.feriados || t.limiteEntrega || t.inicioSolicitudes || t.limiteSolicitudes);
      if (!queda) this.borrador.limpiar();
    };
  }
  reintentar(){this.revision.update(v=>v+1);}
  constructor(){effect(cleanup=>{const active=this.session.active();this.revision();this.filas.set(null);this.consultaFallida.set(false);if(!active)return;this.borrador.recuperar();const sub=this.http.get<Trimestre[]>('/api/v1/calendario').subscribe({next:rows=>this.filas.set(rows),error:()=>this.consultaFallida.set(true)});cleanup(()=>sub.unsubscribe());});}
  local(value:string,zone:string){return new Intl.DateTimeFormat('es-DO',{timeZone:zone,dateStyle:'medium',timeStyle:'long'}).format(new Date(value));}
  proponer(){const fechas=[this.entrega,this.inicio,this.limite];if(fechas.some(v=>!/(?:Z|[+-]\d\d:\d\d)$/.test(v))){this.error.set('Incluye el desplazamiento horario en los tres límites.');return;}this.enviar('',{periodo:this.periodo,zona:this.zona,feriados:this.feriados.split(',').map(v=>v.trim()).filter(Boolean),limiteEntrega:this.entrega,inicioSolicitudes:this.inicio,limiteSolicitudes:this.limite},'Ajuste propuesto. Queda pendiente de aprobación del Superadministrador.',this.alConfirmar(false));}
  proponerAnual(){const propuestas=this.trimestres.map(q=>({periodo:q.periodo,zona:this.zona,feriados:q.feriados.split(',').map(v=>v.trim()).filter(Boolean),limiteEntrega:q.limiteEntrega,inicioSolicitudes:q.inicioSolicitudes,limiteSolicitudes:q.limiteSolicitudes}));if(propuestas.some(p=>[p.limiteEntrega,p.inicioSolicitudes,p.limiteSolicitudes].some(v=>!/(?:Z|[+-]\d\d:\d\d)$/.test(v)))){this.error.set('Incluye el desplazamiento horario en los tres límites de cada trimestre.');return;}this.enviar('/anual',{trimestres:propuestas},'Los cuatro trimestres quedaron propuestos, pendientes de aprobación del Superadministrador.',this.alConfirmar(true));}
  aprobar(id:string){this.enviar('/'+id+'/aprobacion',{},'Trimestre aprobado.');}
  private enviar(path:string,body:object,mensaje:string,hecho?:()=>void){if(this.ocupado())return;this.ocupado.set(true);this.error.set('');this.mensaje.set('');this.http.post('/api/v1/calendario'+path,body).subscribe({next:()=>{hecho?.();this.ocupado.set(false);this.mensaje.set(mensaje);this.revision.update(v=>v+1);},error:(e:HttpErrorResponse)=>{this.ocupado.set(false);this.error.set(e.error?.title ?? 'No se confirmó el cambio. Consulta el calendario antes de reintentar.');}});}
}
