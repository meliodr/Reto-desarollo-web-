import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Pendiente {
  poaId:string; evidenciaId:string; anio:number; periodoOrigen:string; declaracion:string;
  producto:string; actividad:string; tipo:string; referencia:string; version:number;
  observacion:string|null; presentadaEn:string; cerradaEn:string; responsableRevision:string; estadoAlCierre:string; aportanteAlCierre:string|null;
}

@Component({
  imports:[DatePipe,RouterLink],
  template:`<section class="page-heading"><div><h1>Evidencias pendientes de cierre</h1><p>Revisión de evidencias que quedaron pendientes en cierres oficiales, incluso de años anteriores.</p></div><a routerLink="/poas">Volver a los POA</a></section>
    @if(cargando()){<p role="status">Consultando pendientes…</p>}
    @else if(error()){<p class="notice notice-error" role="alert">No se pudieron consultar los pendientes. <button type="button" class="text-button" (click)="cargar()">Reintentar</button></p>}
    @else if(!pendientes().length){<p>No hay evidencias pendientes de cierre.</p>}
    @else {<ul>@for(p of pendientes();track p.evidenciaId){<li class="panel">
      <h2>{{p.producto}} · {{p.actividad}}</h2><p>POA {{p.anio}} · período de origen {{p.periodoOrigen}}</p>
      <p>Declaración: {{p.declaracion}}</p><p>Evidencia {{p.tipo}} v{{p.version}}: {{p.referencia}}</p>
      <p>{{p.observacion || 'Pendiente de validación al cierre.'}}</p>
      <p>Presentada: {{p.presentadaEn | date:'dd/MM/yyyy, HH:mm'}} · Cerrada: {{p.cerradaEn | date:'dd/MM/yyyy, HH:mm'}}</p>
      <p>Al cierre: {{p.estadoAlCierre}} · @if(p.aportanteAlCierre){Corrección del aportante: {{p.aportanteAlCierre}}}@else{Revisión del área pendiente.}</p>
      <p>Regularización del cierre: {{p.responsableRevision}}</p>
      <a [routerLink]="['/poas',p.poaId,'ejecucion']">Abrir ejecución del POA {{p.anio}}</a>
    </li>}</ul>}`,
})
export class PoaPendientes {
  readonly pendientes=signal<Pendiente[]>([]);
  readonly cargando=signal(true);
  readonly error=signal(false);
  private readonly http=inject(HttpClient);
  constructor(){this.cargar();}
  cargar(){this.error.set(false);this.cargando.set(true);this.http.get<Pendiente[]>('/api/v1/poas/pendientes-de-cierre').subscribe({
    next: pendientes => {this.pendientes.set(pendientes);this.cargando.set(false);},
    error: () => {this.error.set(true);this.cargando.set(false);},
  });}
}
