import { DatePipe, DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Session } from '../auth/session';
import { PoaCorrecciones } from './poa-correcciones';
import { PoaReprogramaciones } from './poa-reprogramaciones';

interface Anual { anio:number; actividadesAnuales?:{actividadId:string;unidad:string;regla:string|null;programado:number|null;verificado:number|null;cumplimientoVerificado:number|null}[]; trimestres:{id:string;resultado:{actividades:{actividadId:string;verificado:number;unidad:string;cumplimientoVerificado:number|null}[]}}[] }
interface ActividadCerrada {areaId?:string; responsable?:string; actividadId:string; productoVersionId?:string; nombreActividad?:string; unidad:string; programado:number|null; declarado:number|null; verificado:number; cumplimientoDeclarado:number|null; cumplimientoVerificado:number|null; semaforo?:'rojo'|'amarillo'|'verde'|'no_aplica'; sinReporte?:boolean; accionCorrectiva?:string|null; detallePendiente?:{ejecucionId:string;valor:number;evidencias:string[]|null}[]}
interface Cierre {id:string;periodo:string;resultado?:{actividades:ActividadCerrada[]}}
interface Regularizacion {id:string;evidenciaId:string;decision:string;periodoResolucion:string;periodoOrigen:string;periodoCierre:string;diferenciaValor:number;motivo:string;sujeto:string;verificadoOriginal:number;verificadoRegularizado:number}
interface Row { id: string; consecuencia:string|null; accionCorrectiva:string|null; metaAlDeclarar:number|null; poaVersionId:string|null; productoVersionId:string|null; actividadId: string; periodo: string; valor: number; resultado: string; desviacion: string | null; evidencias: { id: string; version: number; tipo: string; referencia: string; tieneArchivo?:boolean; autorSujeto:string; registradaEn:string; estado: string; observacion: string | null; revisiones?:{estado:string;observacion:string|null;sujeto:string;registradaEn:string}[] }[] }
@Component({
  imports: [RouterLink,DatePipe,PoaCorrecciones,PoaReprogramaciones],
  template: `
    <a class="back-link" [routerLink]="['/poas', poaId]">← Volver a la programación</a>
    <section class="page-heading"><p class="eyebrow">POA · Ejecución</p><h1>Avances y evidencias</h1><p>Declaraciones, revisión y cierres conservan por separado lo informado y lo verificado.</p></section>
    <nav class="execution-nav" aria-label="Secciones de ejecución">
      <button type="button" (click)="irA('historial-ejecucion')"><span>01</span> Avances <strong>{{rows().length}}</strong></button>
      <button type="button" (click)="irA('cierres-ejecucion')"><span>02</span> Cierres <strong>{{closures().length}}</strong></button>
      <button type="button" (click)="irA('anual-ejecucion')"><span>03</span> Resultado anual</button>
      <button type="button" (click)="irA('regularizaciones-ejecucion')"><span>04</span> Regularizaciones <strong>{{regularizations().length}}</strong></button>
    </nav>
    @if (error()) { <p role="alert" class="notice notice-error">{{ error() }}</p> }
    @if (message()) { <p role="status" class="notice">{{ message() }}</p> }
    @if (canWrite()) { <section class="panel"><h2>Registrar avance</h2><form (submit)="declare($event)">
      <label>Actividad ID <input name="actividadId" required></label><label>Período (primer día del mes) <input name="periodo" type="date" required></label>
      <label>Valor ejecutado <input name="valor" type="number" min="0" step="0.0001" required></label><label>Resultado <textarea name="resultado" required maxlength="2000"></textarea></label>
      <label>Motivo si no se alcanzó la meta <textarea name="desviacion" maxlength="2000"></textarea></label>
      <label>Consecuencias <textarea name="consecuencia" maxlength="2000"></textarea></label>
      <label>Acción correctiva propuesta <textarea name="accionCorrectiva" maxlength="2000"></textarea></label><button class="button button-primary" [disabled]="busy()">Guardar avance</button>
    </form></section> }
    <section class="panel execution-section" id="historial-ejecucion" aria-labelledby="historial-ejecucion-titulo" tabindex="-1"><h2 id="historial-ejecucion-titulo">Historial de ejecución</h2>@if (rows().length) { <ul>@for (row of rows(); track row.id) { <li><strong>{{ row.periodo | date:'MMMM y' }} · {{ row.valor }}</strong><p>{{ row.resultado }}</p>@if (row.desviacion) { <p>Desviación: {{ row.desviacion }}</p> }@if(canWrite() && !cerrado(row.periodo)){<form aria-label="Presentar evidencia" (submit)="accion($event,'/evidencias',{ejecucionId:row.id})"><label>Tipo de evidencia<select name="tipo">@for(t of tipos; track t){<option [value]="t">{{t}}</option>}</select></label><label>Referencia del soporte<input name="referencia" required maxlength="2048"></label><label>Archivo opcional (hasta 5 MiB; no se admite para URL)<input type="file" name="archivo"></label><button [disabled]="busy()">Presentar evidencia</button></form>}
    @if(row.consecuencia){<p>Consecuencias: {{row.consecuencia}}</p>}@if(row.accionCorrectiva){<p>Acción propuesta: {{row.accionCorrectiva}}</p>}
    <details><summary>Planificación al declarar</summary>@if(row.poaVersionId){<p>Versión POA: {{row.poaVersionId}}</p><p>Versión del producto: {{row.productoVersionId}}</p>}@else{<p>El registro histórico no identifica las versiones de origen.</p>}@if(row.metaAlDeclarar!=null){<p>Meta mensual al declarar: {{row.metaAlDeclarar}}</p>}</details>
    @for (item of row.evidencias; track item.id) { <p>Evidencia v{{ item.version }} · {{ item.tipo }} · {{ item.estado }} · {{ item.referencia }} @if(item.observacion){— {{item.observacion}}}</p>
    <p>Presentada por {{item.autorSujeto}} · {{item.registradaEn | date:'short'}}</p>
    @if(item.tieneArchivo){<button type="button" (click)="descargar(item.id)">Descargar archivo de evidencia</button>}
    <app-poa-correcciones (cambioGuardado)="load()" [url]="url+'/evidencias/'+item.id+'/correcciones'" [cerrado]="cerrado(row.periodo)"/>
    @if(item.revisiones?.length){<details><summary>Historial de revisión</summary>@for(h of item.revisiones;track $index){<p>{{h.registradaEn | date:'short'}} · {{h.sujeto}} · {{h.estado}} {{h.observacion}}</p>}</details>}
    @if(puedeRevisar() && !cerrado(row.periodo)){<form aria-label="Revisar evidencia" (submit)="accion($event,'/evidencias/'+item.id+'/revision')"><label>Decisión<select name="estado" #decision (change)="0"><option value="observada">Observar</option><option value="validada">Validar</option></select></label><label>Motivo de la observación<textarea name="observacion" maxlength="1000" [required]="decision.value==='observada'"></textarea></label><button [disabled]="busy()">Guardar revisión</button></form>}
    @if(puedeCerrar()){ @if(cierrePendiente(item.id);as c){<form aria-label="Regularizar evidencia" (submit)="accion($event,'/regularizaciones',{cierreId:c.id,evidenciaId:item.id})"><label>Decisión<select name="decision"><option value="validada">Validar</option><option value="rechazada">Rechazar</option></select></label><label>Período de resolución (primer día del mes)<input type="date" name="periodoResolucion" required></label><label>Motivo<textarea name="motivo" required maxlength="1000"></textarea></label><button [disabled]="busy()">Registrar sin modificar el cierre</button></form>} } }</li> }</ul> } @else { <p>Aún no hay avances registrados.</p> }</section>
    <section class="panel execution-section" id="cierres-ejecucion" aria-labelledby="cierres-ejecucion-titulo" tabindex="-1"><h2 id="cierres-ejecucion-titulo">Cierres</h2>@if(puedeCerrar()){<form aria-label="Cerrar trimestre" (submit)="cerrar($event,trimestre.value)"><label>Primer día del trimestre <input type="date" required #trimestre [readOnly]="busy()" (input)="rojos.set([])"></label>@for(r of rojos(); track r.id){<label>Acción correctiva para {{r.nombre}}<textarea [name]="r.id" required maxlength="2000"></textarea></label>}<button [disabled]="busy()">Cerrar trimestre</button></form>}@if (closures().length) {
      <fieldset><legend>Filtrar resultados históricos</legend><label>Trimestre del cierre<select #periodo (change)="fPeriodo.set(periodo.value)"><option value="">Todos</option>@for(c of closures();track c.id){<option [value]="c.periodo">{{c.periodo}}</option>}</select></label>
      <label>Área del cierre<select id="area-cierre" #areaCierre (change)="fArea.set(areaCierre.value)"><option value="">Todas</option>@for(a of areas();track a){<option [value]="a">{{a}}</option>}</select></label>
      <label>Responsable del cierre<select id="responsable-cierre" #respCierre (change)="fResponsable.set(respCierre.value)"><option value="">Todos</option>@for(r of responsables();track r){<option [value]="r">{{r}}</option>}</select></label>
      <label>Versión del producto<select #prod (change)="fProducto.set(prod.value)"><option value="">Todas</option>@for(p of productos();track p){<option [value]="p">{{p}}</option>}</select></label>
      <label for="nivel-cierre">Nivel de cumplimiento</label><select id="nivel-cierre" #nivel (change)="fNivel.set(nivel.value)"><option value="">Todos</option><option value="rojo">Rojo</option><option value="amarillo">Amarillo</option><option value="verde">Verde</option><option value="no_aplica">No aplica</option><option value="sin_dato">Sin clasificación histórica</option></select></fieldset>
      <label>Agrupar resultados por<select id="agrupar-cierre" #agrupar (change)="grupo.set(agrupar.value)">
        <option value="">Sin agrupar</option><option value="periodo">Trimestre</option><option value="areaId">Área</option>
        <option value="responsable">Responsable</option><option value="productoVersionId">Versión de producto</option>
        <option value="semaforo">Nivel de cumplimiento</option><option value="estado">Estado de reporte</option>
      </select></label>
      @if(grupo()){<ul aria-label="Actividades por grupo">@for(g of grupos();track g[0]){<li data-grupo>{{g[0]}}: {{g[1]}}</li>}</ul>}
      <p class="result-count" role="status">Resultados de actividad y trimestre: {{totalFiltrado()}}</p>@if(totalFiltrado() === 0){<p class="empty-results">No hay resultados para los filtros seleccionados. Prueba otro trimestre, área o responsable.</p>}<ul>@for (c of cortesFiltrados(); track c.id) { <li><details><summary>{{ c.periodo | date:'MMMM y' }} · resultado al cierre</summary>
        @for(f of c.actividades;track f.actividadId){<section><h3>Actividad {{f.nombreActividad ?? f.actividadId}}</h3>
          <p>Programado: {{f.programado === null ? 'Sin programación' : f.programado + ' ' + f.unidad}}</p>
          <p>Declarado: {{f.declarado === null ? 'Sin reporte' : f.declarado + ' ' + f.unidad}} ({{f.cumplimientoDeclarado == null ? 'No calculable' : f.cumplimientoDeclarado + ' %'}})</p>
          <p>Verificado: {{f.verificado}} {{f.unidad}} ({{f.cumplimientoVerificado == null ? 'No calculable' : f.cumplimientoVerificado + ' %'}})</p>
          @if(f.semaforo){<p>Semáforo oficial: {{f.semaforo === 'no_aplica' ? 'No aplica' : f.semaforo}}</p>}
          @if(f.sinReporte){<p>Omisión: venció la entrega sin reporte.</p>}
          @if(f.accionCorrectiva){<p>Acción correctiva al cierre: {{f.accionCorrectiva}}</p>}
          @for(p of f.detallePendiente;track p.ejecucionId){<p>Pendiente: {{p.valor}} {{f.unidad}} · {{p.evidencias?.length ? 'Con evidencia sin aceptar al cierre' : 'Sin evidencia al cierre'}}</p>}
        </section>}
      </details></li> }</ul> } @else { <p>No hay cierres trimestrales.</p> }</section>
    <section class="panel execution-section" id="anual-ejecucion" aria-labelledby="anual-ejecucion-titulo" tabindex="-1"><h2 id="anual-ejecucion-titulo">Cierre anual</h2>
      @if (anual(); as a) { <p>POA {{a.anio}} · resultado conservado al cierre</p>
        @if(a.actividadesAnuales; as resumen){<h3>Resultado anual por actividad</h3><ul>@for(f of resumen;track $index){<li>{{f.actividadId}} · {{ f.regla === 'valor_final' ? 'Valor final' : f.regla === 'acumulativa' ? 'Acumulado' : 'Sin regla validada' }}: {{f.verificado ?? 'Sin medición'}} de {{f.programado ?? 'Sin programación'}} {{f.unidad}} · {{f.cumplimientoVerificado === null ? 'No aplica' : f.cumplimientoVerificado + ' %'}}</li>}</ul>}
        @for(t of a.trimestres;track t.id;let n=$index){<details><summary>Trimestre {{n+1}}</summary>
          @for(f of t.resultado.actividades;track f.actividadId){<p>{{f.actividadId}}: {{f.verificado}} {{f.unidad}} verificados · {{ f.cumplimientoVerificado === null ? 'No aplica' : f.cumplimientoVerificado + ' %' }}</p>}
        </details>}
      } @else if(puedeCerrar()){<button type="button" class="button button-primary" [disabled]="busy() || closures().length < 4" (click)="consolidar()">Consolidar los cuatro cierres</button>} @else {<p>Aún no se ha consolidado el año.</p>}
    </section>
    <section class="panel execution-section" id="regularizaciones-ejecucion" aria-labelledby="regularizaciones-ejecucion-titulo" tabindex="-1"><h2 id="regularizaciones-ejecucion-titulo">Regularizaciones</h2>@if (regularizations().length) { <ul>@for (r of regularizations(); track r.id) { <li>{{ r.decision }} · origen {{ r.periodoOrigen | date:'MMMM y' }} · cierre original {{ r.periodoCierre | date:'MMMM y' }} · verificado original {{r.verificadoOriginal}}, regularizado {{r.verificadoRegularizado}} (diferencia {{r.diferenciaValor}}) · decidió {{r.sujeto}} · resuelta en {{ r.periodoResolucion | date:'MMMM y' }} — {{ r.motivo }}</li> }</ul> } @else { <p>No hay regularizaciones.</p> }</section>
    <app-poa-reprogramaciones [planUrl]="planUrl"/>
  `,
  styleUrl: './poa-ejecucion.css',
})
export class PoaEjecucion {
  private readonly document=inject(DOCUMENT);
  irA(id:string){const destino=this.document.getElementById(id);destino?.scrollIntoView({block:'start'});destino?.focus({preventScroll:true});}
  cierrePendiente(id:string){return !this.regularizations().some(r=>r.evidenciaId===id) && this.closures().find(c=>c.resultado?.actividades.some(a=>a.detallePendiente?.some(p=>p.evidencias?.includes(id))));}
  private readonly http=inject(HttpClient); private readonly route=inject(ActivatedRoute); private readonly session=inject(Session);
  readonly poaId=this.route.snapshot.paramMap.get('id')!;
  readonly planUrl=`/api/v1/poas/${encodeURIComponent(this.poaId)}`;
  readonly url=this.planUrl+'/ejecucion';
  readonly rows=signal<Row[]>([]);readonly closures=signal<Cierre[]>([]);readonly regularizations=signal<Regularizacion[]>([]);
  readonly fPeriodo=signal(''); readonly fProducto=signal(''); readonly fNivel=signal('');
  readonly fArea=signal(''); readonly fResponsable=signal('');
  private opciones(campo:'areaId'|'responsable'|'productoVersionId') {
    return computed(()=>[...new Set(this.closures().flatMap(c=>(c.resultado?.actividades??[]).flatMap(a=>a[campo]?[a[campo]]:[])))]);
  }
  readonly productos=this.opciones('productoVersionId');
  readonly areas=this.opciones('areaId');
  readonly responsables=this.opciones('responsable');
  readonly cortesFiltrados=computed(()=>this.closures().filter(c=>!this.fPeriodo() || c.periodo===this.fPeriodo()).map(c=>({...c,actividades:(c.resultado?.actividades??[]).filter(a=>
    (!this.fArea() || a.areaId===this.fArea()) && (!this.fResponsable() || a.responsable===this.fResponsable()) &&
    (!this.fProducto() || a.productoVersionId===this.fProducto()) && (!this.fNivel() || (a.semaforo??'sin_dato')===this.fNivel()))})).filter(c=>c.actividades.length || (!this.fNivel() && !this.fProducto() && !this.fArea() && !this.fResponsable())));
  readonly grupo=signal('');
  readonly grupos=computed(()=>{
    const totales=new Map<string,number>();
    for(const corte of this.cortesFiltrados()) for(const fila of corte.actividades){
      const opciones:Record<string,string|undefined>={periodo:corte.periodo,areaId:fila.areaId,
        responsable:fila.responsable,productoVersionId:fila.productoVersionId,semaforo:fila.semaforo,
        estado:fila.sinReporte==null?undefined:fila.sinReporte?'Sin reporte':'Reportada'};
      const clave=opciones[this.grupo()]||'Sin dato';
      totales.set(clave,(totales.get(clave)??0)+1);
    }
    return [...totales];
  });
  readonly totalFiltrado=computed(()=>this.cortesFiltrados().reduce((total,c)=>total+c.actividades.length,0));
  readonly error=signal('');readonly message=signal('');readonly busy=signal(false);
  readonly canWrite=()=>['ResponsableArea','AnalistaPlanificacion','Planificador'].includes(this.session.active()?.rol??'');
  readonly anual=signal<Anual|null>(null);
  readonly puedeCerrar=()=>this.session.active()?.rol==='DirectorPlanificacion';
  readonly tipos=['pdf','excel','imagen','acta','contrato','url'];
  readonly puedeRevisar=()=>['DirectorArea','DirectorPlanificacion'].includes(this.session.active()?.rol??'');
  cerrado(periodo:string){const mes=Number(periodo.slice(5,7));const inicio=periodo.slice(0,5)+String(1+3*Math.floor((mes-1)/3)).padStart(2,'0')+'-01';return this.closures().some(c=>c.periodo===inicio);}
  readonly rojos=signal<{id:string;nombre:string}[]>([]);
  cerrar(event:Event,periodo:string){
    event.preventDefault();const form=event.target as HTMLFormElement;if(this.busy()||!form.reportValidity())return;
    this.busy.set(true);this.error.set('');this.message.set('');
    this.http.post(this.url+'/cierres?periodo='+encodeURIComponent(periodo),Object.fromEntries(new FormData(form))).subscribe({
      next:()=>{this.busy.set(false);this.rojos.set([]);form.reset();this.message.set('Trimestre cerrado.');this.load();},
      error:(e:HttpErrorResponse)=>{this.busy.set(false);if(Array.isArray(e.error?.pendientes))this.rojos.set(e.error.pendientes);this.error.set(e.error?.title??'No se pudo cerrar el trimestre.');}
    });
  }
  accion(event:Event,ruta:string,extra:Record<string,string>={}){
    event.preventDefault();if(this.busy())return;
    const form=event.target as HTMLFormElement;if(!form.reportValidity())return;
    const body:Record<string,string>={...extra};new FormData(form).forEach((v,k)=>{if(typeof v==='string')body[k]=v.trim();});
    const archivo=form.querySelector<HTMLInputElement>('input[type=file]')?.files?.[0];
    this.error.set('');this.message.set('');
    if(archivo && (!archivo.size || archivo.size>5242880 || body['tipo']==='url')){this.error.set('Usa un archivo no vacío de hasta 5 MiB y un tipo distinto de URL.');return;}
    this.busy.set(true);
    const guardar=()=>this.http.post(this.url+ruta,body).subscribe({next:()=>{form.reset();this.busy.set(false);this.message.set('Decisión o registro guardado.');this.load();},error:(e:HttpErrorResponse)=>{this.busy.set(false);this.error.set(Object.values(e.error?.errors??{}).flat().join(' ')||e.error?.title||'No se pudo guardar.');}});
    if(!archivo){guardar();return;}
    const lector=new FileReader();lector.onload=()=>{body['archivo']=String(lector.result).split(',',2)[1];guardar();};
    lector.onerror=()=>{this.busy.set(false);this.error.set('No se pudo leer el archivo. No se guardó la evidencia.');};lector.readAsDataURL(archivo);
  }
  descargar(id:string){
    this.http.get(this.url+'/evidencias/'+encodeURIComponent(id)+'/archivo',{responseType:'blob'}).subscribe({next:blob=>{
      const enlace=document.createElement('a');enlace.href=URL.createObjectURL(blob);enlace.download='evidencia-'+id+'.bin';enlace.click();setTimeout(()=>URL.revokeObjectURL(enlace.href),1000);
    },error:()=>this.error.set('No se pudo descargar el archivo de evidencia.')});
  }
  constructor(){this.load();this.http.get<Anual|null>(this.url+'/cierre-anual').subscribe({next:a=>this.anual.set(a),error:()=>this.error.set('No se pudo consultar el cierre anual.')});}
  consolidar(){if(this.busy())return;this.busy.set(true);this.http.post<Anual>(this.url+'/cierre-anual',{}).subscribe({next:a=>{this.anual.set(a);this.busy.set(false);this.message.set('Cierre anual consolidado.');},error:(e:HttpErrorResponse)=>{this.busy.set(false);this.error.set(e.error?.title??'No se pudo consolidar el año.');}});}
  declare(event:Event){event.preventDefault();const form=event.target as HTMLFormElement;const data=new FormData(form);this.busy.set(true);this.http.post(this.url+'/avances',{actividadId:data.get('actividadId'),periodo:data.get('periodo'),valor:Number(data.get('valor')),resultado:data.get('resultado'),desviacion:data.get('desviacion')||null,consecuencia:data.get('consecuencia')||null,accionCorrectiva:data.get('accionCorrectiva')||null}).subscribe({next:()=>{this.busy.set(false);form.reset();this.message.set('Avance registrado.');this.load();},error:(e:HttpErrorResponse)=>{this.busy.set(false);this.error.set(e.error?.title??'No se pudo registrar el avance.');}});}
  protected load(){this.http.get<{avances:Row[];cierres:Cierre[];regularizaciones:Regularizacion[]}>(this.url).subscribe({next:r=>{this.rows.set(r.avances);this.closures.set(r.cierres);this.regularizations.set(r.regularizaciones);},error:(e:HttpErrorResponse)=>this.error.set(e.error?.title??'No se pudo cargar la ejecución.')});}
}