import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { takeUntil } from 'rxjs';
import { BorradorLocal, BorradoresLocales } from '../auth/borradores-locales';
import { Session } from '../auth/session';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { IncidenciaFila, revisarFilasExcel } from './revision-filas-excel';

interface Responsable { emisor: string; sujeto: string; nombre?: string; dependenciaId?: string | null }
interface Cuenta extends Responsable { responsable: boolean }
interface Unidad { id: string; nombre: string }
interface Fila {
  filaExcel: number; codigo: string; producto: string; actividad: string; unidad: string; meta: string;
  meses: (string | null)[]; responsable: string; eje?: string; referenciasInvolucrados?: string[];
}
interface Vinculo {
  origen: string; accion: string; persona: Cuenta | null; unidadOrigenId: string | null;
  responsabilidad: string; avanzar: boolean; evidenciar: boolean; motivoExclusion: string;
}
interface Propuesta extends Fila {
  regla: string; cuenta: Responsable | null; inicio: string; fin: string;
  ejeId: string | null; objetivoId: string | null; motivoAlineacion: string;
  unidadOriginal: string; vinculos: Vinculo[];
}
interface Correcciones { filas: Propuesta[]; motivo: string }
interface EjeExcel { id: string; nombre: string; activo: boolean; objetivos: {id: string; codigo: string; nombre: string; activo: boolean}[] }
interface Revision {
  id: string; confirmada: boolean; dependenciaId?: string; institucionDestino?: string; areaDestino?: string;
  requiereMotivoDestino?: boolean; cuentas?: Cuenta[];
  estrategia?: {versionId: string; nombre: string; numero: number; ejes: EjeExcel[]} | null;
  revision: {institucion: string; area: string; periodo: string; filas: Fila[]; incidencias: {fila: number; campo: string; causa: string}[]};
}

@Component({selector:'sisplan-revision-excel',imports:[FormsModule],styleUrl:'./revision-excel-poa.css',template:`<details><summary>Revisar matriz Excel del POA</summary>
<p>Revisa todas las filas. Solo la confirmación incorpora productos al borrador.</p>
@if (areas(); as inscritas) {
  <label>Área de destino
    <select [ngModel]="area()" (ngModelChange)="seleccion.set($event)" [disabled]="ocupado() || inscritas.length === 1">
      <option value="">Seleccionar área</option>
      @for (a of inscritas; track a.id) { <option [value]="a.id">{{a.nombre}}</option> }
    </select>
  </label>
}
<label>Matriz institucional (.xlsx) <input type="file" accept=".xlsx" #archivo [disabled]="ocupado() || !ruta()" (change)="cargar(archivo.files?.[0]); archivo.value=''" /></label>
@if(error()){<p role="alert">{{error()}}</p>}
@if(datos(); as carga){<p>{{carga.revision.institucion}} · {{carga.revision.area}} · {{carga.revision.periodo}}</p>
@if (carga.areaDestino) { <p>Destino · {{carga.institucionDestino}} · {{carga.areaDestino}}</p> }
@if(carga.confirmada){<p role="status">Matriz incorporada al borrador.</p>} @else {
@if (local?.mensaje(); as mensaje) { <p role="status">{{mensaje}}</p> }
<div (input)="recordar()" (change)="recordar()">
@if (carga.requiereMotivoDestino) {
  <label>Explica por qué corresponde importar en esta institución y área
    <textarea [(ngModel)]="motivoDestino" [disabled]="ocupado()" maxlength="1000" required></textarea>
  </label>
}
<p>{{carga.revision.filas.length}} filas para revisar. Los datos de origen se conservan aunque corrijas la propuesta.</p>
@if(carga.estrategia; as estrategia){<p>Integración con {{estrategia.nombre}} · Versión {{estrategia.numero}}. Selecciona el eje de cada fila; no se asignan correspondencias automáticamente.</p>}
@for(i of carga.revision.incidencias;track $index){<p>Origen, fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}
@for(f of propuestas;track f.filaExcel){<details><summary>Fila {{f.filaExcel}} · {{ f.producto }}</summary><fieldset [disabled]="ocupado()"><legend>Correcciones de la fila {{f.filaExcel}}</legend>
<label>Código <input [(ngModel)]="f.codigo" (ngModelChange)="invalidarComprobacion()" /></label><label>Producto <textarea [(ngModel)]="f.producto"></textarea></label>
<label>Actividad <textarea [(ngModel)]="f.actividad" (ngModelChange)="invalidarComprobacion()"></textarea></label><label>Unidad del catálogo · Origen {{f.unidadOriginal || 'sin unidad'}}
  <select [(ngModel)]="f.unidad" required>
    <option value="">Seleccionar unidad</option>
    @for (unidad of catalogo(); track unidad.codigo) { <option [value]="unidad.codigo">{{unidad.nombre}}</option> }
  </select>
</label>
<label>Meta anual <input inputmode="decimal" [(ngModel)]="f.meta" (ngModelChange)="invalidarComprobacion()" /></label>
<label>Regla <select [(ngModel)]="f.regla" (ngModelChange)="invalidarComprobacion()"><option value="">Seleccionar regla</option><option value="acumulativa">Aportes acumulativos</option><option value="valor_final">Valor final al corte</option><option value="reduccion">Reducción · fórmula pendiente</option><option value="maximo">Máximo · fórmula pendiente</option><option value="promedio">Promedio · fórmula pendiente</option></select></label>
<div class="meses">@for(m of nombresMes;track m;let n=$index){<label>{{m}} <input inputmode="decimal" [(ngModel)]="f.meses[n]" (ngModelChange)="invalidarComprobacion()" /></label>}</div>
<p>Cargo en origen: {{f.responsable}}</p><label>Cuenta responsable <select [(ngModel)]="f.cuenta"><option [ngValue]="null">Seleccionar responsable</option>@for(r of responsablesArea();track r){<option [ngValue]="r">{{etiqueta(r)}}</option>}</select></label>
@for(v of f.vinculos; track $index) {
  <fieldset class="constancia">
    <legend>Involucrado en origen · {{v.origen}}</legend>
    <label>Qué hacer con la referencia
      <select [(ngModel)]="v.accion">
        <option value="">Revisar referencia</option>
        <option value="proponer">Proponer una persona</option>
        <option value="excluir">Excluir con justificación</option>
      </select>
    </label>
    @if (v.accion === 'excluir') {
      <label>Justificación de la exclusión <textarea [(ngModel)]="v.motivoExclusion" maxlength="1000" required></textarea></label>
    } @else if (v.accion === 'proponer') {
      <label>Cuenta de Involucrado
        <select [(ngModel)]="v.persona" (ngModelChange)="v.unidadOrigenId = $event?.dependenciaId ?? null">
          <option [ngValue]="null">Seleccionar persona</option>
          @for (cuenta of involucrados(); track cuenta) { <option [ngValue]="cuenta">{{etiqueta(cuenta)}}</option> }
        </select>
      </label>
      <label>Unidad de procedencia
        <select [(ngModel)]="v.unidadOrigenId" [disabled]="!!v.persona?.dependenciaId" required>
          <option [ngValue]="null">Seleccionar unidad</option>
          @for (u of unidades(); track u.id) { <option [value]="u.id">{{u.nombre}}</option> }
        </select>
      </label>
      <label>Responsabilidad <textarea [(ngModel)]="v.responsabilidad" maxlength="500" required></textarea></label>
      <label class="permiso"><input type="checkbox" [(ngModel)]="v.avanzar"> Registrar avances</label>
      <label class="permiso"><input type="checkbox" [(ngModel)]="v.evidenciar"> Aportar evidencias</label>
      <p>La propuesta requiere autorización. Si procede de otra área, su director debe dar conformidad.</p>
    }
  </fieldset>
}
<label>Inicio <input type="date" [(ngModel)]="f.inicio" /></label><label>Fin <input type="date" [(ngModel)]="f.fin" /></label>
@if(carga.estrategia; as estrategia){
<p>Eje en origen: {{f.eje || 'Sin eje declarado'}}</p>
<label>Eje de la versión del PEI <select [(ngModel)]="f.ejeId" (ngModelChange)="f.objetivoId=null"><option [ngValue]="null">Seleccionar eje</option>@for(e of estrategia.ejes;track e.id){@if(e.activo){<option [value]="e.id">{{e.nombre}}</option>}}</select></label>
<label>Objetivo estratégico, si corresponde <select [(ngModel)]="f.objetivoId"><option [ngValue]="null">Sin objetivo específico</option>@for(o of objetivos(f.ejeId);track o.id){@if(o.activo){<option [value]="o.id">{{o.codigo}} · {{o.nombre}}</option>}}</select></label>
<label class="constancia">Constancia de Planificación si el eje difiere <textarea maxlength="1000" [(ngModel)]="f.motivoAlineacion" [attr.aria-describedby]="'ayuda-alineacion-excel-'+f.filaExcel"></textarea></label>
<p [id]="'ayuda-alineacion-excel-'+f.filaExcel">Una diferencia con el eje de origen requiere revisión y constancia de Planificación. Se conserva el texto original y la corrección.</p>
}
</fieldset></details>}
</div>
<button type="button" [disabled]="ocupado()" (click)="revisar()">Comprobar códigos, actividades y metas</button>
@if(comprobacion(); as incidencias){<div role="status"><p>Comprobación de códigos, actividades y metas: {{incidencias.length}} incidencias. Vuelve a comprobar después de cada cambio; los demás campos se validan al confirmar.</p>@for(i of incidencias;track $index){<p>Fila {{i.fila}} · {{i.campo}}: {{i.causa}}</p>}</div>}
<button type="button" class="button button-primary" [disabled]="ocupado() || sinResolver()" (click)="confirmar(carga)">Confirmar todas las filas en el borrador</button>}}
</details>`})
export class RevisionExcelPoa {
  readonly url = input.required<string>();
  readonly etag = input.required<string>();
  readonly responsables = input.required<Responsable[]>();
  readonly areas = input<Unidad[] | null>(null);
  readonly catalogo = input<{codigo: string; nombre: string}[]>([]);
  readonly unidades = input<Unidad[]>([]);
  readonly incorporada = output<void>();
  readonly datos = signal<Revision | null>(null);
  readonly error = signal('');
  readonly ocupado = signal(false);
  readonly seleccion = signal('');
  readonly area = computed(() => {
    const opciones = this.areas();
    if (opciones?.length === 1) return opciones[0].id;
    return opciones?.find(a => a.id === this.seleccion())?.id ?? '';
  });
  readonly ruta = computed(() => {
    if (!this.areas()) return this.url() + '/excel';
    return this.area() ? this.url() + '/excel?dependenciaId=' + encodeURIComponent(this.area()) : '';
  });
  readonly responsablesArea = computed(() => this.datos()?.cuentas?.filter(c => c.responsable) ?? this.responsables());
  readonly involucrados = computed(() => this.datos()?.cuentas?.filter(c => !c.responsable) ?? []);
  private readonly drafts = inject(BorradoresLocales);
  local: BorradorLocal<Correcciones> | null = null;
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly destroy = inject(DestroyRef);
  readonly nombresMes = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  readonly comprobacion = signal<IncidenciaFila[] | null>(null);
  propuestas: Propuesta[] = [];
  motivoDestino = '';

  constructor() {
    this.session.contextChanged.pipe(takeUntilDestroyed()).subscribe(() => {
      this.seleccion.set('');
      this.mostrar(null);
      this.ocupado.set(false);
    });
    effect(cleanup => {
      const ruta = this.ruta();
      this.session.active();
      this.mostrar(null);
      this.error.set('');
      this.ocupado.set(false);
      if (!ruta) return;
      this.ocupado.set(true);
      const sub = this.http.get<Revision | null>(ruta).pipe(takeUntil(this.session.contextChanged)).subscribe({
        next: r => { this.mostrar(r); this.ocupado.set(false); },
        error: () => { this.error.set('No se pudo consultar la última revisión.'); this.ocupado.set(false); },
      });
      cleanup(() => sub.unsubscribe());
    });
  }

  private mostrar(r: Revision | null) {
    this.propuestas = (r?.revision.filas ?? []).map(f => ({
      ...f, meses: [...f.meses], regla: '', cuenta: null, inicio: '', fin: '', ejeId: null,
      objetivoId: null, motivoAlineacion: '', unidadOriginal: f.unidad,
      unidad: this.catalogo().some(u => u.codigo === f.unidad) ? f.unidad : '',
      vinculos: (f.referenciasInvolucrados ?? []).map(origen => ({
        origen, accion: '', persona: null, unidadOrigenId: null,
        responsabilidad: '', avanzar: false, evidenciar: false, motivoExclusion: '',
      })),
    }));
    this.motivoDestino = '';
    this.comprobacion.set(null);
    this.datos.set(r);
    this.local = null;
    if (!r) return;
    const local = this.drafts.abrir<Correcciones>('excel-poa', `${this.ruta()}/${r.id}`);
    if (r.confirmada) { local.eliminar(); return; }
    this.local = local;
    const copia = local.leer((v): v is Correcciones => this.valida(v));
    if (!copia) return;
    this.motivoDestino = copia.valor.motivo;
    // Los selectores necesitan las cuentas vigentes, no los objetos de la copia local.
    const vigente = <T extends Responsable>(lista: T[], elegida: Responsable | null) =>
      lista.find(c => c.emisor === elegida?.emisor && c.sujeto === elegida.sujeto && c.dependenciaId === elegida.dependenciaId) ?? null;
    this.propuestas = copia.valor.filas.map((f, n) => {
      const original = this.propuestas[n];
      const cuenta = vigente(this.responsablesArea(), f.cuenta);
      const vinculos = f.vinculos.map(v => ({...v, persona: vigente(this.involucrados(), v.persona)}));
      return {...f, cuenta, vinculos, unidadOriginal: original.unidadOriginal, eje: original.eje, responsable: original.responsable};
    });
  }

  private valida(valor: unknown): valor is Correcciones {
    const v = valor as Partial<Correcciones> | null;
    const texto = (s: unknown) => typeof s === 'string';
    const opcional = (s: unknown) => s === null || texto(s);
    return texto(v?.motivo) && Array.isArray(v?.filas) && v.filas.length === this.propuestas.length &&
      v.filas.every((f, n) => {
        const origen = this.propuestas[n];
        return f?.filaExcel === origen.filaExcel &&
          [f.codigo,f.producto,f.actividad,f.unidad,f.meta,f.regla,f.inicio,f.fin,f.motivoAlineacion].every(texto) &&
          opcional(f.ejeId) && opcional(f.objetivoId) && Array.isArray(f.meses) && f.meses.length === 12 && f.meses.every(opcional) &&
          Array.isArray(f.vinculos) && f.vinculos.length === origen.vinculos.length && f.vinculos.every((p, i) =>
            p?.origen === origen.vinculos[i].origen && ['','proponer','excluir'].includes(p.accion) &&
            texto(p.responsabilidad) && texto(p.motivoExclusion) && opcional(p.unidadOrigenId) &&
            typeof p.avanzar === 'boolean' && typeof p.evidenciar === 'boolean');
      });
  }

  recordar(incierto = false) {
    this.local?.guardar({filas: this.propuestas, motivo: this.motivoDestino}, '', incierto);
  }

  etiqueta(c: Responsable) {
    const unidad = this.unidades().find(u => u.id === c.dependenciaId)?.nombre;
    return [c.nombre !== c.sujeto ? c.nombre : '', unidad, c.sujeto, c.emisor].filter(Boolean).join(' · ');
  }

  objetivos(eje: string | null) { return this.datos()?.estrategia?.ejes.find(e => e.id === eje)?.objetivos ?? []; }
  revisar() { this.comprobacion.set(revisarFilasExcel(this.propuestas)); }
  invalidarComprobacion() { this.comprobacion.set(null); }

  sinResolver() {
    return (this.datos()?.requiereMotivoDestino && !this.motivoDestino.trim()) ||
      this.propuestas.some(f => f.vinculos.some(v => v.accion === 'excluir'
        ? !v.motivoExclusion.trim()
        : v.accion !== 'proponer' || !v.persona || !v.unidadOrigenId || !v.responsabilidad.trim()));
  }

  private fallo(e: HttpErrorResponse) {
    const detalles = Object.entries(e.error?.errors ?? {}).map(([campo, m]) => campo + ': ' + m).join('; ');
    this.error.set(detalles || e.error?.title || 'No se pudo guardar. Comprueba el archivo y la versión del expediente.');
    this.ocupado.set(false);
  }

  cargar(file?: File) {
    const ruta = this.ruta();
    if (!file || this.ocupado() || !ruta) return;
    if (file.size > 3000000) { this.error.set('El límite por matriz es 3 MB.'); return; }
    this.ocupado.set(true);
    this.error.set('');
    this.http.post<Revision>(ruta, file, {headers: {
      'If-Match': this.etag(), 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }}).pipe(takeUntil(this.session.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
      next: r => { if (this.ruta() === ruta) { this.mostrar(r); this.ocupado.set(false); } },
      error: e => { if (this.ruta() === ruta) this.fallo(e); },
    });
  }

  confirmar(c: Revision) {
    if (this.ocupado() || c.confirmada || c !== this.datos() || this.sinResolver()
      || (this.areas() && c.dependenciaId !== this.area())) return;
    this.error.set('');
    this.ocupado.set(true);
    const target = this.url();
    const identidad = (r: Responsable | null) => r ? {emisor: r.emisor, sujeto: r.sujeto} : null;
    const filas = this.propuestas.map(f => ({
      filaExcel: f.filaExcel, codigo: f.codigo, producto: f.producto, actividad: f.actividad, unidad: f.unidad,
      regla: f.regla, inicio: f.inicio, fin: f.fin, ejeId: f.ejeId, objetivoId: f.objetivoId, motivoAlineacion: f.motivoAlineacion,
      responsable: identidad(f.cuenta), meses: f.meses.map(v => v?.trim().replace(',', '.') || null),
      meta: f.meta.trim().replace(',', '.'),
      participantes: f.vinculos.map(v => v.accion === 'excluir'
        ? {origen: v.origen, motivoExclusion: v.motivoExclusion}
        : {origen: v.origen, persona: identidad(v.persona), unidadOrigenId: v.unidadOrigenId,
          responsabilidad: v.responsabilidad, avanzar: v.avanzar, evidenciar: v.evidenciar}),
    }));
    this.recordar(true);
    this.http.post(target + '/excel/' + c.id + '/confirmar', {filas, motivoDestino: this.motivoDestino}, {
      headers: {'If-Match': this.etag()},
    }).pipe(takeUntil(this.session.contextChanged), takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        if (this.datos() !== c) return;
        this.ocupado.set(false);
        this.mostrar({...c, confirmada: true});
        this.incorporada.emit();
      },
      error: e => {
        if (this.datos() !== c) return;
        this.recordar(e.status === 0 || e.status >= 500);
        this.fallo(e);
      },
    });
  }
}