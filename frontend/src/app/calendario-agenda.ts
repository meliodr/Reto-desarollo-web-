import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ES } from './locale-es';

export interface EventoCalendario {
  id: string;
  tipo: TipoEvento;
  titulo: string;
  detalle: string | null;
  inicio: string;
  fin: string | null;
  ruta: string | null;
}
export type TipoEvento =
  | 'solicitudes'
  | 'entrega'
  | 'evaluacion'
  | 'cierre'
  | 'vencimiento'
  | 'aprobacion'
  | 'plan'
  | 'feriado';

export const tiposEvento: { tipo: TipoEvento; nombre: string }[] = [
  { tipo: 'solicitudes', nombre: 'Ventanas de solicitudes' },
  { tipo: 'entrega', nombre: 'Límites de entrega' },
  { tipo: 'evaluacion', nombre: 'Evaluación trimestral' },
  { tipo: 'cierre', nombre: 'Cierres de trimestre' },
  { tipo: 'vencimiento', nombre: 'Vencimientos de actividades' },
  { tipo: 'aprobacion', nombre: 'Aprobaciones y publicaciones' },
  { tipo: 'plan', nombre: 'Vigencia de los POA' },
  { tipo: 'feriado', nombre: 'Feriados' },
];

/** Fecha local en formato ISO, sin pasar por UTC para no mover el día. */
export function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Días visibles del mes: semanas completas de lunes a domingo. */
export function diasDelMes(anio: number, mes: number) {
  const primero = new Date(anio, mes, 1);
  const inicio = new Date(anio, mes, 1 - ((primero.getDay() + 6) % 7));
  const ultimo = new Date(anio, mes + 1, 0);
  const fin = new Date(anio, mes, ultimo.getDate() + ((7 - ultimo.getDay()) % 7));
  const dias: Date[] = [];
  for (let d = inicio; d <= fin; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    dias.push(d);
  return dias;
}

@Component({
  selector: 'app-calendario-agenda',
  imports: [DatePipe, RouterLink],
  templateUrl: './calendario-agenda.html',
  styleUrl: './calendario-agenda.css',
})
export class CalendarioAgenda {
  private readonly http = inject(HttpClient);
  protected readonly es = ES;
  readonly revision = input(0);
  readonly tipos = tiposEvento;
  readonly semana = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  readonly hoy = iso(new Date());
  readonly mes = signal(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  readonly eventos = signal<EventoCalendario[]>([]);
  readonly cargando = signal(true);
  readonly error = signal(false);
  readonly ocultos = signal<ReadonlySet<TipoEvento>>(new Set());
  readonly diaElegido = signal<string | null>(null);
  private readonly intento = signal(0);

  readonly dias = computed(() => diasDelMes(this.mes().getFullYear(), this.mes().getMonth()));
  readonly semanas = computed(() => {
    const dias = this.dias();
    return Array.from({ length: dias.length / 7 }, (_, i) => dias.slice(7 * i, 7 * i + 7));
  });
  private readonly botones = viewChildren<ElementRef<HTMLButtonElement>>('botonDia');
  readonly foco = linkedSignal(() => {
    const mes = iso(this.mes());
    return this.diaElegido() ?? (mes.slice(0, 7) === this.hoy.slice(0, 7) ? this.hoy : mes);
  });

  navegar(event: KeyboardEvent, indice: number) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const inicio = indice - (indice % 7);
    const destino = new Map([
      ['ArrowLeft', indice - 1],
      ['ArrowRight', indice + 1],
      ['ArrowUp', indice - 7],
      ['ArrowDown', indice + 7],
      ['Home', inicio],
      ['End', inicio + 6],
    ]).get(event.key);
    if (destino === undefined) return;
    event.preventDefault();
    this.botones()[destino]?.nativeElement.focus();
  }

  readonly visibles = computed(() => this.eventos().filter((e) => !this.ocultos().has(e.tipo)));
  readonly porDia = computed(() => {
    const mapa = new Map<string, EventoCalendario[]>();
    for (const e of this.visibles()) {
      const fin = e.fin ?? e.inicio;
      for (const d of this.dias()) {
        const k = iso(d);
        if (k >= e.inicio && k <= fin) mapa.set(k, [...(mapa.get(k) ?? []), e]);
      }
    }
    return mapa;
  });
  /** Agenda del mes, o del día elegido, ordenada por fecha. */
  readonly agenda = computed(() => {
    const dia = this.diaElegido();
    const m = iso(this.mes()).slice(0, 7);
    const lista = this.visibles().filter((e) =>
      dia
        ? e.inicio <= dia && (e.fin ?? e.inicio) >= dia
        : e.inicio.slice(0, 7) <= m && (e.fin ?? e.inicio).slice(0, 7) >= m,
    );
    const grupos = new Map<string, EventoCalendario[]>();
    for (const e of lista) {
      const clave = dia ?? (e.inicio.slice(0, 7) < m ? `${m}-01` : e.inicio);
      grupos.set(clave, [...(grupos.get(clave) ?? []), e]);
    }
    return [...grupos].sort(([a], [b]) => a.localeCompare(b));
  });
  readonly conteo = computed(() => {
    const c = new Map<TipoEvento, number>();
    const m = iso(this.mes()).slice(0, 7);
    for (const e of this.eventos())
      if (e.inicio.slice(0, 7) <= m && (e.fin ?? e.inicio).slice(0, 7) >= m)
        c.set(e.tipo, (c.get(e.tipo) ?? 0) + 1);
    return c;
  });

  constructor() {
    effect((cleanup) => {
      this.revision();
      this.intento();
      const dias = this.dias();
      this.cargando.set(true);
      this.error.set(false);
      const sub = this.http
        .get<EventoCalendario[]>('/api/v1/calendario/eventos', {
          params: { desde: iso(dias[0]), hasta: iso(dias[dias.length - 1]) },
        })
        .subscribe({
          next: (e) => {
            this.eventos.set(e);
            this.cargando.set(false);
          },
          error: () => {
            this.eventos.set([]);
            this.error.set(true);
            this.cargando.set(false);
          },
        });
      cleanup(() => sub.unsubscribe());
    });
  }

  mover(delta: number) {
    const m = this.mes();
    this.mes.set(new Date(m.getFullYear(), m.getMonth() + delta, 1));
    this.diaElegido.set(null);
  }
  irAHoy() {
    const h = new Date();
    this.mes.set(new Date(h.getFullYear(), h.getMonth(), 1));
    this.diaElegido.set(null);
  }
  alternar(tipo: TipoEvento) {
    const s = new Set(this.ocultos());
    if (s.has(tipo)) s.delete(tipo);
    else s.add(tipo);
    this.ocultos.set(s);
  }
  elegir(d: Date) {
    const k = iso(d);
    this.diaElegido.set(this.diaElegido() === k ? null : k);
    if (d.getMonth() !== this.mes().getMonth())
      this.mes.set(new Date(d.getFullYear(), d.getMonth(), 1));
    this.foco.set(k);
  }
  enMes(d: Date) {
    return d.getMonth() === this.mes().getMonth();
  }
  clave(d: Date) {
    return iso(d);
  }
  reintentar() {
    this.intento.update((n) => n + 1);
  }
  fecha(texto: string) {
    const [a, m, d] = texto.split('-').map(Number);
    return new Date(a, m - 1, d);
  }
  nombreTipo(tipo: TipoEvento) {
    return this.tipos.find((t) => t.tipo === tipo)?.nombre ?? tipo;
  }
}
