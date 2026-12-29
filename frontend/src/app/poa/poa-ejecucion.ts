import { recordar } from '../auth/memoria-vista';
import { BorradorRecuperado, FormularioConservado } from '../auth/borradores-memoria';
import { DatePipe, DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Session } from '../auth/session';
import { PoaCorrecciones } from './poa-correcciones';
import { ES } from '../locale-es';
import { PoaReprogramaciones } from './poa-reprogramaciones';

interface Anual { anio:number; actividadesAnuales?:{actividadId:string;unidad:string;regla:string|null;programado:number|null;verificado:number|null;cumplimientoVerificado:number|null}[]; trimestres:{id:string;resultado:{actividades:{actividadId:string;regla?:string|null;verificado:number;unidad:string;cumplimientoVerificado:number|null}[]}}[] }
interface ActividadCerrada {areaId?:string; responsable?:string; actividadId:string; productoVersionId?:string; nombreActividad?:string; regla?:string|null; sinReglaValidada?:boolean; unidad:string; programado:number|null; declarado:number|null; verificado:number; cumplimientoDeclarado:number|null; cumplimientoVerificado:number|null; semaforo?:'rojo'|'amarillo'|'verde'|'no_aplica'|null; sinReporte?:boolean; accionCorrectiva?:string|null; detallePendiente?:{ejecucionId:string;valor:number;evidencias:string[]|null}[]}
interface Cierre {id:string;periodo:string;resultado?:{actividades:ActividadCerrada[]}}
interface Regularizacion {id:string;evidenciaId:string;decision:string;periodoResolucion:string;periodoOrigen:string;periodoCierre:string;diferenciaValor:number;motivo:string;sujeto:string;verificadoOriginal:number;verificadoRegularizado:number}
interface Row { id: string; consecuencia:string|null; accionCorrectiva:string|null; metaAlDeclarar:number|null; regla:string|null; poaVersionId:string|null; productoVersionId:string|null; actividadId: string; periodo: string; valor: number; resultado: string; desviacion: string | null; evidencias: { id: string; version: number; tipo: string; referencia: string; tipoOriginal?:string; referenciaOriginal?:string; tieneArchivo?:boolean; autorSujeto:string; registradaEn:string; estado: string; observacion: string | null; revisiones?:{estado:string;observacion:string|null;sujeto:string;registradaEn:string}[] }[] }
@Component({
  imports: [RouterLink,DatePipe,FormularioConservado,BorradorRecuperado,PoaCorrecciones,PoaReprogramaciones],
  template: `
    <a class="back-link" [routerLink]="['/poas', poaId]">← Volver a la programación</a>
    <section class="page-heading"><h1>Avances y evidencias</h1><p>Declaraciones, revisión y cierres conservan por separado lo informado y lo verificado.</p></section>
    <div class="kpi-grid" aria-label="Resumen de la ejecución">
      <div class="kpi glass kpi-destacado"><span class="kpi-etiqueta">Avances en verde</span><span class="kpi-valor">{{ pctVerde() ?? '—' }}<small>{{ pctVerde() === null ? '' : '%' }}</small></span><span class="kpi-nota">{{ conteoSemaforo().verde }} de {{ conMeta() }} avances con meta del mes</span></div>
      <div class="kpi glass"><span class="kpi-etiqueta">Evidencias por revisar</span><span class="kpi-valor">{{ evidencias('presentada') }}</span><span class="kpi-nota">Presentadas, sin decisión</span></div>
      <div class="kpi glass"><span class="kpi-etiqueta">Evidencias observadas</span><span class="kpi-valor">{{ evidencias('observada') }}</span><span class="kpi-nota">Requieren corrección</span></div>
      <div class="kpi glass"><span class="kpi-etiqueta">Trimestres cerrados</span><span class="kpi-valor">{{ closures().length }}<small>de 4</small></span><span class="kpi-nota">{{ evidencias('validada') }} evidencias validadas</span></div>
    </div>
    <nav class="execution-nav" aria-label="Secciones de ejecución">
      <button type="button" (click)="irA('historial-ejecucion')">Avances <strong>{{rows().length}}</strong></button>
      <button type="button" (click)="irA('cierres-ejecucion')">Cierres <strong>{{closures().length}}</strong></button>
      <button type="button" (click)="irA('anual-ejecucion')">Resultado anual</button>
      <button type="button" (click)="irA('regularizaciones-ejecucion')">Regularizaciones <strong>{{regularizations().length}}</strong></button>
    </nav>
    @if (error()) { <p role="alert" class="notice notice-error">{{ error() }}</p> }
    @if (message()) { <p role="status" class="notice">{{ message() }}</p> }
    @if (canWrite()) { <section class="panel registro-avance"><h2>Registrar avance</h2><form class="form-rejilla" [conservar]="url + '/avance'" #copia="conservado" (submit)="declare($event)">
      <sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" />
      @if (actividades().length) { <label>Actividad <select name="actividadId" required><option value="">Seleccionar actividad</option>@for (a of actividades(); track a.id) { <option [value]="a.id">{{ a.nombre }}</option> }</select></label> }
      @else { <label>Actividad ID <input name="actividadId" required></label> }<label>Período (primer día del mes) <input name="periodo" type="date" required></label>
      <label>Valor ejecutado <input name="valor" type="number" min="0" step="0.0001" required></label><label>Resultado <textarea name="resultado" required maxlength="2000"></textarea></label>
      <label>Motivo si no se alcanzó la meta <textarea name="desviacion" maxlength="2000"></textarea></label>
      <label>Consecuencias <textarea name="consecuencia" maxlength="2000"></textarea></label>
      <label>Acción correctiva propuesta <textarea name="accionCorrectiva" maxlength="2000"></textarea></label><button class="button button-primary" [disabled]="busy()">Guardar avance</button>
    </form></section> }
    <section class="panel execution-section" id="historial-ejecucion" aria-labelledby="historial-ejecucion-titulo" tabindex="-1"><h2 id="historial-ejecucion-titulo">Historial de ejecución</h2>
    @if (rows().length) {
      <div class="filtros ejec-filtros" role="group" aria-label="Filtrar avances">
        <label>Actividad<select (change)="fActividad.set($any($event.target).value)"><option value="" [selected]="!fActividad()">Todas</option>@for (a of actividadesConAvance(); track a.id) { <option [value]="a.id" [selected]="fActividad() === a.id">{{ a.nombre }}</option> }</select></label>
        <label>Mes<select (change)="fMes.set($any($event.target).value)"><option value="" [selected]="!fMes()">Todos</option>@for (m of meses(); track m) { <option [value]="m" [selected]="fMes() === m">{{ m + '-01' | date:'MMMM y':'':es }}</option> }</select></label>
        <label>Estado de la evidencia<select [value]="fEvidencia()" (change)="fEvidencia.set($any($event.target).value)"><option value="">Todos</option><option value="presentada">Por revisar</option><option value="observada">Observada</option><option value="validada">Validada</option><option value="sin">Sin evidencia</option></select></label>
        <label>Semáforo declarado<select [value]="fSemaforo()" (change)="fSemaforo.set($any($event.target).value)"><option value="">Todos</option><option value="verde">Verde (90 % o más)</option><option value="amarillo">Amarillo (desde 70 % hasta menos de 90 %)</option><option value="rojo">Rojo (menos de 70 %)</option><option value="sin_meta">Sin meta del mes</option><option value="sin_regla">Sin regla validada</option></select></label>
      </div>
      <p class="result-count" role="status">Mostrando {{ filasFiltradas().length }} de {{ rows().length }} avances</p>
    }
    @if (filasFiltradas().length) { <ul class="ejec-lista">@for (row of filasFiltradas(); track row.id) { <li class="ejec-avance" [attr.data-semaforo]="semaforo(row)">
      <div class="ejec-cabecera"><span class="ejec-luz" aria-hidden="true"></span><h3>{{ nombre(row.actividadId) }}</h3>
        <span class="chip" [class]="'chip ' + tonoEvidencia(row)">{{ estadoEvidencia(row) }}</span></div>
      <div class="ejec-cifras">
        <div><span>Periodo</span><strong>{{ row.periodo | date:'MMMM y':'':es }}</strong></div>
        <div><span>Valor ejecutado</span><strong>{{ row.valor }}</strong></div>
        <div><span>Meta del mes</span><strong>{{ row.metaAlDeclarar ?? '—' }}</strong></div>
        <div><span>Cumplimiento declarado</span><strong class="ejec-pct">{{ row.regla !== 'acumulativa' && row.regla !== 'valor_final' ? 'Sin regla validada' : cumplimiento(row) === null ? 'Sin meta' : cumplimiento(row) + ' %' }}</strong></div>
      </div>
      <p class="ejec-resultado">{{ row.resultado }}</p>@if (row.desviacion) { <p>Desviación: {{ row.desviacion }}</p> }@if(canWrite() && !cerrado(row.periodo)){<form aria-label="Presentar evidencia" [conservar]="url + '/evidencia/' + row.id" #copia="conservado" (submit)="accion($event,'/evidencias',{ejecucionId:row.id})"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Tipo de evidencia<select name="tipo">@for(t of tipos; track t){<option [value]="t">{{t}}</option>}</select></label><label>Referencia del soporte<input name="referencia" required maxlength="2048"></label><label>Archivo opcional (hasta 5 MiB; no se admite para URL)<input type="file" name="archivo"><small>Si sales antes de enviar, tendrás que seleccionar el archivo de nuevo.</small></label><button type="submit" class="button button-secondary" [disabled]="busy()">Presentar evidencia</button></form>}
    @if(row.consecuencia){<p>Consecuencias: {{row.consecuencia}}</p>}@if(row.accionCorrectiva){<p>Acción propuesta: {{row.accionCorrectiva}}</p>}
    <details><summary>Planificación al declarar</summary>@if(row.poaVersionId){<p>Versión POA: {{row.poaVersionId}}</p><p>Versión del producto: {{row.productoVersionId}}</p>}@else{<p>El registro histórico no identifica las versiones de origen.</p>}@if(row.metaAlDeclarar!=null){<p>Meta mensual al declarar: {{row.metaAlDeclarar}}</p>}</details>
    @for (item of row.evidencias; track item.id) { <p class="ejec-evidencia">Evidencia v{{ item.version }} · {{ item.tipo }} · {{ item.estado }} · {{ item.referencia }} @if(item.observacion){— {{item.observacion}}}</p>
    @if(item.tipoOriginal && (item.tipoOriginal !== item.tipo || item.referenciaOriginal !== item.referencia)) {
      <p>Original: {{item.tipoOriginal}} · {{item.referenciaOriginal}}</p>
    }
    <p>Presentada por {{item.autorSujeto}} · {{item.registradaEn | date:'dd/MM/yyyy, HH:mm'}}</p>
    @if(item.tieneArchivo){<button type="button" [attr.aria-label]="'Descargar archivo de evidencia v' + item.version + ': ' + item.referencia" (click)="descargar(item.id)">Descargar archivo de evidencia</button>}
    <app-poa-correcciones (cambioGuardado)="load()" [url]="url+'/evidencias/'+item.id+'/correcciones'" [cerrado]="cerrado(row.periodo)"/>
    @if(item.revisiones?.length){<details><summary>Historial de revisión</summary>@for(h of item.revisiones;track $index){<p>{{h.registradaEn | date:'dd/MM/yyyy, HH:mm'}} · {{h.sujeto}} · {{h.estado}} {{h.observacion}}</p>}</details>}
    @if(puedeRevisar() && !cerrado(row.periodo)){<form aria-label="Revisar evidencia" [conservar]="url + '/revision/' + item.id" #copia="conservado" (submit)="accion($event,'/evidencias/'+item.id+'/revision')"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Decisión<select name="estado" #decision (change)="0"><option value="observada">Observar</option><option value="validada">Validar</option></select></label><label>Motivo de la observación<textarea name="observacion" maxlength="1000" [required]="decision.value==='observada'"></textarea></label><button type="submit" class="button button-secondary" [disabled]="busy()">Guardar revisión</button></form>}
    @if(puedeCerrar()){ @if(cierrePendiente(item.id);as c){<form aria-label="Regularizar evidencia" [conservar]="url + '/regularizacion/' + item.id" #copia="conservado" (submit)="accion($event,'/regularizaciones',{cierreId:c.id,evidenciaId:item.id})"><sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" /><label>Decisión<select name="decision"><option value="validada">Validar</option><option value="rechazada">Rechazar</option></select></label><label>Período de resolución (primer día del mes)<input type="date" name="periodoResolucion" required></label><label>Motivo<textarea name="motivo" required maxlength="1000"></textarea></label><button type="submit" class="button button-secondary" [disabled]="busy()">Registrar sin modificar el cierre</button></form>} } }</li> }</ul> } @else { <p class="vacio">{{ rows().length ? 'No hay avances que coincidan con los filtros.' : 'Aún no hay avances registrados.' }}</p> }</section>
    <section class="panel execution-section" id="cierres-ejecucion" aria-labelledby="cierres-ejecucion-titulo" tabindex="-1"><h2 id="cierres-ejecucion-titulo">Cierres</h2>@if(puedeCerrar()){<p>El trimestre actual puede cerrarse antes de tiempo solo cuando todas sus metas tienen resultados verificados y no quedan pendientes. Los cierres habituales al terminar el trimestre no cambian.</p><form aria-label="Cerrar trimestre" (submit)="cerrar($event,trimestre.value)"><label>Primer día del trimestre <input type="date" required #trimestre [readOnly]="busy()" (input)="rojos.set([])"></label>@for(r of rojos(); track r.id){<label>Acción correctiva para {{r.nombre}}<textarea [name]="r.id" required maxlength="2000"></textarea></label>}<button type="submit" class="button button-secondary" [disabled]="busy()">Cerrar trimestre</button></form>}@if (closures().length) {
      <fieldset><legend>Filtrar resultados históricos</legend><label>Trimestre del cierre<select #periodo (change)="fPeriodo.set(periodo.value)"><option value="" [selected]="!fPeriodo()">Todos</option>@for(c of closures();track c.id){<option [value]="c.periodo" [selected]="fPeriodo() === c.periodo">{{c.periodo}}</option>}</select></label>
      <label>Área del cierre<select id="area-cierre" #areaCierre (change)="fArea.set(areaCierre.value)"><option value="" [selected]="!fArea()">Todas</option>@for(a of areas();track a){<option [value]="a" [selected]="fArea() === a">{{a}}</option>}</select></label>
      <label>Responsable del cierre<select id="responsable-cierre" #respCierre (change)="fResponsable.set(respCierre.value)"><option value="" [selected]="!fResponsable()">Todos</option>@for(r of responsables();track r){<option [value]="r" [selected]="fResponsable() === r">{{r}}</option>}</select></label>
      <label>Versión del producto<select #prod (change)="fProducto.set(prod.value)"><option value="" [selected]="!fProducto()">Todas</option>@for(p of productos();track p){<option [value]="p" [selected]="fProducto() === p">{{p}}</option>}</select></label>
      <label for="nivel-cierre">Nivel de cumplimiento</label><select id="nivel-cierre" #nivel [value]="fNivel()" (change)="fNivel.set(nivel.value)"><option value="">Todos</option><option value="rojo">Rojo</option><option value="amarillo">Amarillo</option><option value="verde">Verde</option><option value="no_aplica">No aplica</option><option value="sin_dato">Sin clasificación histórica</option></select></fieldset>
      <label>Agrupar resultados por<select id="agrupar-cierre" #agrupar [value]="grupo()" (change)="grupo.set(agrupar.value)">
        <option value="">Sin agrupar</option><option value="periodo">Trimestre</option><option value="areaId">Área</option>
        <option value="responsable">Responsable</option><option value="productoVersionId">Versión de producto</option>
        <option value="semaforo">Nivel de cumplimiento</option><option value="estado">Estado de reporte</option>
      </select></label>
      @if(grupo()){<ul aria-label="Actividades por grupo">@for(g of grupos();track g[0]){<li data-grupo>{{g[0]}}: {{g[1]}}</li>}</ul>}
      <p class="result-count" role="status">Resultados de actividad y trimestre: {{totalFiltrado()}}</p>@if(totalFiltrado() === 0){<p class="empty-results">No hay resultados para los filtros seleccionados. Prueba otro trimestre, área o responsable.</p>}<ul>@for (c of cortesFiltrados(); track c.id) { <li><details><summary>{{ c.periodo | date:'MMMM y':'':es }} · resultado al cierre</summary>
        @if(cobertura(c.actividades); as datos){
          <section aria-label="Cobertura al cierre">
            <h3>Cobertura de actividades con meta positiva</h3>
            <p>Declaradas: {{datos.declaradas}} · Verificadas: {{datos.verificadas}}</p>
            <p>Pendientes de revisión: {{datos.pendientes}} · Sin reporte: {{datos.omitidas}}</p>
            <p>Declaraciones pendientes: {{datos.declaracionesPendientes}}</p>
          </section>
        }
        @for(f of c.actividades;track f.actividadId){<section class="corte-actividad"><h3>Actividad {{f.nombreActividad ?? f.actividadId}}</h3>
          <p>Programado: {{f.programado === null ? 'Sin programación' : f.programado + ' ' + f.unidad}}</p>
          <p>Declarado: {{f.declarado === null ? 'Sin reporte' : f.declarado + ' ' + f.unidad}} ({{f.sinReglaValidada ? 'Sin regla validada' : f.cumplimientoDeclarado == null ? 'No calculable' : f.cumplimientoDeclarado + ' %'}})</p>
          <p>Verificado: {{f.verificado}} {{f.unidad}} ({{f.sinReglaValidada ? 'Sin regla validada' : f.cumplimientoVerificado == null ? 'No calculable' : f.cumplimientoVerificado + ' %'}})</p>
          @if(f.sinReglaValidada){<p>Sin fórmula validada: no se calcula porcentaje ni semáforo.</p>}
          @if(f.semaforo){<p class="semaforo-oficial" [attr.data-nivel]="f.semaforo">Semáforo oficial: {{f.semaforo === 'no_aplica' ? 'No aplica' : f.semaforo}}</p>}
          @if(f.sinReporte){<p>Omisión: venció la entrega sin reporte.</p>}
          @if(f.accionCorrectiva){<p>Acción correctiva al cierre: {{f.accionCorrectiva}}</p>}
          @for(p of f.detallePendiente;track p.ejecucionId){<p>Pendiente: {{p.valor}} {{f.unidad}} · {{p.evidencias?.length ? 'Con evidencia sin aceptar al cierre' : 'Sin evidencia al cierre'}}</p>}
        </section>}
      </details></li> }</ul> } @else { <p>No hay cierres trimestrales.</p> }</section>
    <section class="panel execution-section" id="anual-ejecucion" aria-labelledby="anual-ejecucion-titulo" tabindex="-1"><h2 id="anual-ejecucion-titulo">Cierre anual</h2>
      @if (anual(); as a) { <p>POA {{a.anio}} · resultado conservado al cierre</p>
        @if(a.actividadesAnuales; as resumen){<h3>Resultado anual por actividad</h3><ul>@for(f of resumen;track $index){<li>{{f.actividadId}} · {{ f.regla === undefined ? 'Regla no registrada' : f.regla === 'valor_final' ? 'Valor final' : f.regla === 'acumulativa' ? 'Acumulado' : 'Sin regla validada' }}: {{f.verificado ?? 'Sin medición'}} de {{f.programado ?? 'Sin programación'}} {{f.unidad}} · {{ f.regla === undefined ? (f.cumplimientoVerificado === null ? 'Sin dato histórico' : f.cumplimientoVerificado + ' % (histórico)') : f.regla !== 'acumulativa' && f.regla !== 'valor_final' ? 'Sin porcentaje ni semáforo' : f.cumplimientoVerificado === null ? 'No aplica' : f.cumplimientoVerificado + ' %'}}</li>}</ul>}
        @for(t of a.trimestres;track t.id;let n=$index){<details><summary>Trimestre {{n+1}}</summary>
          @for(f of t.resultado.actividades;track f.actividadId){<p>{{f.actividadId}}: {{f.verificado}} {{f.unidad}} verificados · {{ f.regla === undefined ? (f.cumplimientoVerificado === null ? 'Sin dato histórico' : f.cumplimientoVerificado + ' % (histórico)') : f.regla !== 'acumulativa' && f.regla !== 'valor_final' ? 'Sin porcentaje ni semáforo' : f.cumplimientoVerificado === null ? 'No aplica' : f.cumplimientoVerificado + ' %' }}</p>}
        </details>}
      } @else if(puedeCerrar()){<button type="button" class="button button-primary" [disabled]="busy() || closures().length < 4" (click)="consolidar()">Consolidar los cuatro cierres</button>} @else {<p>Aún no se ha consolidado el año.</p>}
    </section>
    <section class="panel execution-section" id="regularizaciones-ejecucion" aria-labelledby="regularizaciones-ejecucion-titulo" tabindex="-1"><h2 id="regularizaciones-ejecucion-titulo">Regularizaciones</h2>@if (regularizations().length) { <ul>@for (r of regularizations(); track r.id) { <li>{{ r.decision }} · origen {{ r.periodoOrigen | date:'MMMM y':'':es }} · cierre original {{ r.periodoCierre | date:'MMMM y':'':es }} · verificado original {{r.verificadoOriginal}}, regularizado {{r.verificadoRegularizado}} (diferencia {{r.diferenciaValor}}) · decidió {{r.sujeto}} · resuelta en {{ r.periodoResolucion | date:'MMMM y':'':es }} — {{ r.motivo }}</li> }</ul> } @else { <p>No hay regularizaciones.</p> }</section>
    <app-poa-reprogramaciones [planUrl]="planUrl"/>
  `,
  styleUrl: './poa-ejecucion.css',
})
export class PoaEjecucion {
  protected readonly es=ES;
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
  // RF-055: contar actividades, no sumar unidades ni promediar cumplimiento (RF-047).
  cobertura(filas: ActividadCerrada[]) {
    const programadas = filas.filter(f => f.programado != null && f.programado > 0);
    const total = programadas.length;
    if (!total || programadas.some(f => f.declarado != null && !Array.isArray(f.detallePendiente))) return null;
    const declaradas = programadas.filter(f => f.declarado != null);
    const pendientes = declaradas.filter(f => f.detallePendiente?.length).length;
    const proporcion = (n: number) => `${n} de ${total} (${Math.round(n * 10000 / total) / 100} %)`;
    return {
      declaradas: proporcion(declaradas.length),
      verificadas: proporcion(declaradas.length - pendientes),
      pendientes,
      declaracionesPendientes: declaradas.reduce((n, f) => n + (f.detallePendiente?.length ?? 0), 0),
      omitidas: total - declaradas.length,
    };
  }
  readonly grupo=signal('');
  readonly grupos=computed(()=>{
    const totales=new Map<string,number>();
    for(const corte of this.cortesFiltrados()) for(const fila of corte.actividades){
      const opciones:Record<string,string|null|undefined>={periodo:corte.periodo,areaId:fila.areaId,
        responsable:fila.responsable,productoVersionId:fila.productoVersionId,semaforo:fila.semaforo,
        estado:fila.sinReporte==null?undefined:fila.sinReporte?'Sin reporte':'Reportada'};
      const clave=opciones[this.grupo()]||'Sin dato';
      totales.set(clave,(totales.get(clave)??0)+1);
    }
    return [...totales];
  });
  readonly totalFiltrado=computed(()=>this.cortesFiltrados().reduce((total,c)=>total+c.actividades.length,0));
  readonly error=signal('');readonly message=signal('');readonly busy=signal(false);
  /** Nombres de las actividades del POA; si no se pueden consultar se muestra su identificador. */
  readonly actividades=signal<{id:string;nombre:string}[]>([]);
  readonly fActividad=signal(''); readonly fMes=signal(''); readonly fEvidencia=signal(''); readonly fSemaforo=signal('');
  nombre(id:string){return this.actividades().find(a=>a.id===id)?.nombre ?? 'Actividad '+id;}
  readonly actividadesConAvance=computed(()=>[...new Set(this.rows().map(r=>r.actividadId))].map(id=>({id,nombre:this.nombre(id)})).sort((a,b)=>a.nombre.localeCompare(b.nombre)));
  readonly meses=computed(()=>[...new Set(this.rows().map(r=>r.periodo.slice(0,7)))].sort().reverse());
  cumplimiento(row:Row){
    if (row.regla !== 'acumulativa' && row.regla !== 'valor_final') return null;
    if (!row.metaAlDeclarar) return null;
    const valor = row.valor * 100 / row.metaAlDeclarar;
    const redondeado = Math.round(valor * 100) / 100;
    return this.nivel(valor) === this.nivel(redondeado) ? redondeado : valor;
  }
  /** Mismos umbrales que el semáforo oficial del cierre: 90 % verde, 70 % amarillo. */
  private nivel(valor:number){
    // Absorber únicamente el error de representación binaria en 70 y 90.
    const porcentaje = valor + Number.EPSILON * valor;
    return porcentaje >= 90 ? 'verde' : porcentaje >= 70 ? 'amarillo' : 'rojo';
  }
  semaforo(row:Row){return row.regla !== 'acumulativa' && row.regla !== 'valor_final' ? 'sin_regla' : row.metaAlDeclarar ? this.nivel(row.valor * 100 / row.metaAlDeclarar) : 'sin_meta';}
  ultimaEvidencia(row:Row){return row.evidencias.reduce<Row['evidencias'][number]|null>((u,e)=>!u||e.version>u.version?e:u,null);}
  estadoEvidencia(row:Row){const e=this.ultimaEvidencia(row);return !e?'Sin evidencia':e.estado==='presentada'?'Evidencia por revisar':e.estado==='validada'?'Evidencia validada':'Evidencia observada';}
  tonoEvidencia(row:Row){const e=this.ultimaEvidencia(row)?.estado;return e==='validada'?'chip-ok':e==='observada'?'chip-bad':e==='presentada'?'chip-warn':'chip-neutral';}
  readonly filasFiltradas=computed(()=>this.rows().filter(r=>(!this.fActividad()||r.actividadId===this.fActividad())&&(!this.fMes()||r.periodo.startsWith(this.fMes()))
    &&(!this.fEvidencia()||(this.ultimaEvidencia(r)?.estado??'sin')===this.fEvidencia())&&(!this.fSemaforo()||this.semaforo(r)===this.fSemaforo())));
  readonly conteoSemaforo=computed(()=>{const c={verde:0,amarillo:0,rojo:0};for(const r of this.rows()){const s=this.semaforo(r);if(s==='verde'||s==='amarillo'||s==='rojo')c[s]++;}return c;});
  readonly conMeta=computed(()=>{const c=this.conteoSemaforo();return c.verde+c.amarillo+c.rojo;});
  readonly pctVerde=computed(()=>this.conMeta()?Math.round(this.conteoSemaforo().verde/this.conMeta()*100):null);
  evidencias(estado:string){return this.rows().filter(r=>this.ultimaEvidencia(r)?.estado===estado).length;}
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
  constructor(){
    recordar('ejecucion-' + this.poaId, () => ({
      fPeriodo: this.fPeriodo(),
      fArea: this.fArea(),
      fResponsable: this.fResponsable(),
      fProducto: this.fProducto(),
      fNivel: this.fNivel(),
      grupo: this.grupo(),
      fActividad: this.fActividad(),
      fMes: this.fMes(),
      fEvidencia: this.fEvidencia(),
      fSemaforo: this.fSemaforo()
    }), previo => {
      this.fPeriodo.set(previo.fPeriodo);
      this.fArea.set(previo.fArea);
      this.fResponsable.set(previo.fResponsable);
      this.fProducto.set(previo.fProducto);
      this.fNivel.set(previo.fNivel);
      this.grupo.set(previo.grupo);
      this.fActividad.set(previo.fActividad);
      this.fMes.set(previo.fMes);
      this.fEvidencia.set(previo.fEvidencia);
      this.fSemaforo.set(previo.fSemaforo);
    });
    this.load();
    this.http.get<{actividades:{id:string;nombre:string}[]}>(this.planUrl+'/programacion').subscribe({next:p=>this.actividades.set((p?.actividades??[]).map(a=>({id:a.id,nombre:a.nombre}))),error:()=>this.actividades.set([])});this.http.get<Anual|null>(this.url+'/cierre-anual').subscribe({next:a=>this.anual.set(a),error:()=>this.error.set('No se pudo consultar el cierre anual.')});}
  consolidar(){if(this.busy())return;this.busy.set(true);this.http.post<Anual>(this.url+'/cierre-anual',{}).subscribe({next:a=>{this.anual.set(a);this.busy.set(false);this.message.set('Cierre anual consolidado.');},error:(e:HttpErrorResponse)=>{this.busy.set(false);this.error.set(e.error?.title??'No se pudo consolidar el año.');}});}
  private readonly formularios = new Set<HTMLFormElement>();

  @HostListener('input', ['$event.target'])
  registrarCambio(control: EventTarget | null) {
    if (!(control instanceof HTMLElement)) return;
    const form = control.closest('form');
    // Los formularios conservados solo pierden el archivo, que por seguridad no se retiene.
    if (form?.hasAttribute('data-conservado') &&
        ![...form.querySelectorAll<HTMLInputElement>('input[type=file]')].some(x => x.files?.length)) {
      this.formularios.delete(form);
      return;
    }
    if (form && form.querySelector('button[type=submit], button:not([type])')) this.formularios.add(form);
  }

  @HostListener('reset', ['$event.target'])
  olvidar(form: EventTarget | null) { if (form instanceof HTMLFormElement) this.formularios.delete(form); }

  private sinConservar() { return [...this.formularios].some(form => form.isConnected); }

  canLeave() {
    if (this.busy()) return false;
    return !this.sinConservar() ||
      window.confirm('Tendrás que volver a seleccionar los archivos y a escribir los datos del cierre. ¿Salir?');
  }

  @HostListener('window:beforeunload', ['$event'])
  avisarAlCerrar(event: BeforeUnloadEvent) {
    if (!this.busy() && !this.sinConservar()) return;
    event.preventDefault();
    event.returnValue = true;
  }

  declare(event:Event){
    event.preventDefault();
    if (this.busy()) return;
    const form=event.target as HTMLFormElement;
    const data=new FormData(form);
    this.error.set(''); this.message.set('');
    this.busy.set(true);
    this.http.post(this.url+'/avances',{actividadId:data.get('actividadId'),periodo:data.get('periodo'),valor:Number(data.get('valor')),resultado:data.get('resultado'),desviacion:data.get('desviacion')||null,consecuencia:data.get('consecuencia')||null,accionCorrectiva:data.get('accionCorrectiva')||null}).subscribe({next:()=>{this.busy.set(false);form.reset();this.message.set('Avance registrado.');this.load();},error:(e:HttpErrorResponse)=>{this.busy.set(false);this.error.set(e.error?.title??'No se pudo registrar el avance.');}});}
  protected load(){this.http.get<{avances:Row[];cierres:Cierre[];regularizaciones:Regularizacion[]}>(this.url).subscribe({next:r=>{this.rows.set(r.avances);this.closures.set(r.cierres);this.regularizations.set(r.regularizaciones);},error:(e:HttpErrorResponse)=>this.error.set(e.error?.title??'No se pudo cargar la ejecución.')});}
}
