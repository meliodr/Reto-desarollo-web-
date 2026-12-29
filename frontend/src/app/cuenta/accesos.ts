import { MemoriaVista } from '../auth/memoria-vista';
import { BorradorRecuperado, conTexto, conservarBorrador } from '../auth/borradores-memoria';
import { HttpClient } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntil } from 'rxjs';
import { Session } from '../auth/session';
import { BandejaService } from './bandeja';
import { Directorio } from './directorio';
import { rolEtiqueta } from './roles';

type Operacion = 'deshabilitar' | 'reactivar' | 'asignar' | 'modificar';
interface Perfil {
  rol: string | null;
  dependenciaId: string | null;
  permisoPei: boolean | null;
  permisoPoa: boolean | null;
  soloLectura: boolean | null;
  responsabilidad: string | null;
}
interface Miembro extends Perfil {
  emisor: string;
  sujeto: string;
  nombre: string | null;
  cargo: string | null;
  activa: boolean;
  dependenciaLaboralId: string | null;
  vinculoVigente: boolean;
}
interface Dependencia {
  id: string;
  nombre: string;
  activa: boolean;
}
interface Solicitud extends Perfil {
  id: string;
  solicitanteSujeto: string;
  objetivoEmisor: string;
  objetivoSujeto: string;
  nombre: string | null;
  operacion: Operacion;
  estado: 'pendiente' | 'aprobada' | 'rechazada';
  motivo: string;
  observacion: string | null;
  creadaEn: string;
  decididaEn: string | null;
  decisionSujeto: string | null;
  dependencia: string | null;
  rolAnterior: string | null;
}

const base = '/api/v1/administracion/accesos';
@Component({
  imports: [FormsModule, DatePipe, Directorio, BorradorRecuperado],
  templateUrl: './accesos.html',
  styles: `
    :host, .vista, .seccion, form, .decision { min-width: 0; overflow-wrap: anywhere; }
    .vista, .seccion { grid-template-columns: minmax(0, 1fr); }
    form, .decision, fieldset { display: grid; grid-template-columns: minmax(0, 1fr); gap: .7rem; max-width: 42rem; }
    select, textarea, input:not([type=checkbox]) { min-width: 0; width: 100%; }
    fieldset { border: 1px solid var(--line); border-radius: .8rem; padding: 1rem; margin: 0; min-width: 0; }
    fieldset legend { font-weight: 600; }
    form { margin-top: 1rem; }
    .permisos, .paginacion { display: flex; align-items: center; flex-wrap: wrap; gap: 1rem; }
    .permisos label { display: flex; gap: .35rem; align-items: center; }
    .permisos input { width: auto; }
    .lista-solicitudes { list-style: none; margin: 0; padding: 0; }
    .lista-solicitudes li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(15rem, .8fr); gap: 1rem; padding: 1rem 0; border-top: 1px solid var(--line); }
    .lista-solicitudes p { margin: .45rem 0; }
    small { display: block; color: var(--muted); }
    @media (max-width: 700px) { .lista-solicitudes li { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class Accesos {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly bandeja = inject(BandejaService);
  readonly esAdmin = computed(() => this.session.active()?.rol === 'AdministradorInstitucional');
  readonly esSuperadmin = computed(() => this.session.active()?.rol === 'SuperAdministrador');
  readonly puedeEscribir = computed(() => !this.session.active()?.soloLectura);
  readonly miembros = signal<Miembro[]>([]);
  readonly dependencias = signal<Dependencia[]>([]);
  readonly solicitudes = signal<Solicitud[]>([]);
  readonly pagina = signal(1);
  readonly hayMas = signal(false);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly error = signal('');
  readonly mensaje = signal('');
  readonly rolEtiqueta = rolEtiqueta;
  readonly roles = ['AdministradorInstitucional', 'DirectorPlanificacion', 'AnalistaPlanificacion',
    'ResponsableArea', 'DirectorArea', 'Auditor', 'MaximaAutoridad', 'Involucrado'];
  readonly acciones = {
    asignar: 'Crear perfil de acceso', modificar: 'Modificar perfil',
    deshabilitar: 'Deshabilitar', reactivar: 'Reactivar',
  };
  objetivo = '';
  motivo = '';
  operacion: Operacion | '' = '';
  rol = '';
  dependenciaId = '';
  permisoPei = true;
  permisoPoa = true;
  soloLectura = false;
  responsabilidad = '';

  observaciones: Record<string, string> = {};
  readonly borrador = conservarBorrador({
    nombre: () => 'acceso',
    enCurso: () => this.guardando(),
    leer: () => {
      const m = this.miembros()[Number(this.objetivo)];
      return this.objetivo && m ? {
        emisor: m.emisor, sujeto: m.sujeto, operacion: this.operacion, rol: this.rol,
        dependenciaId: this.dependenciaId, permisoPei: this.permisoPei, permisoPoa: this.permisoPoa,
        soloLectura: this.soloLectura, responsabilidad: this.responsabilidad, motivo: this.motivo,
      } : null;
    },
    restaurar: (previo) => {
      if (!previo) return;
      const { emisor, sujeto, ...campos } = previo;
      const indice = this.miembros().findIndex((m) => m.emisor === emisor && m.sujeto === sujeto);
      if (indice < 0) {
        this.error.set('La persona de la solicitud sin enviar ya no figura en esta institución.');
        return;
      }
      this.elegir(String(indice));
      const m = this.miembros()[indice];
      const permitidas = !m.rol ? ['asignar'] : !m.activa ? ['reactivar']
        : m.vinculoVigente === false ? ['', 'deshabilitar'] : ['', 'deshabilitar', 'modificar'];
      // El estado de la cuenta puede haber cambiado; una acción que ya no procede vuelve a elegirse.
      if (!permitidas.includes(campos.operacion)) campos.operacion = this.operacion;
      Object.assign(this, campos);
    },
  });
  readonly borradorObservaciones = conservarBorrador({
    nombre: () => 'decision-acceso',
    enCurso: () => this.guardando(),
    leer: () => conTexto(this.observaciones),
    restaurar: (previo) => { this.observaciones = previo; },
  });

  private readonly ultimaPagina = inject(MemoriaVista).abrir<number>('solicitudes');

  constructor() {
    this.borradorObservaciones.recuperar();
    effect((cleanup) => {
      this.objetivo = this.motivo = '';
      this.mensaje.set('');
      this.error.set('');
      this.guardando.set(false);
      this.miembros.set([]);
      this.dependencias.set([]);
      this.solicitudes.set([]);
      this.pagina.set(1);
      this.hayMas.set(false);
      if (!this.session.active() || !(this.esAdmin() || this.esSuperadmin())) return;
      if (this.esAdmin() && this.puedeEscribir()) {
        const miembros = this.http.get<Miembro[]>(base + '/miembros').subscribe({
          next: (items) => {
            this.miembros.set(items);
            this.borrador.recuperar();
          },
          error: () => this.error.set('No se pudieron consultar las cuentas de esta institución.'),
        });
        const areas = this.http.get<{ dependencias: Dependencia[] }>('/api/v1/organizacion').subscribe({
          next: (data) => this.dependencias.set(data.dependencias.filter((d) => d.activa)),
          error: () => this.error.set('No se pudieron consultar las dependencias activas.'),
        });
        cleanup(() => { miembros.unsubscribe(); areas.unsubscribe(); });
      }
      this.cargarSolicitudes(this.ultimaPagina.leer() ?? 1);
    });
  }

  private readonly cuenta = viewChild<ElementRef<HTMLSelectElement>>('cuenta');

  desdeDirectorio(indice: string) {
    this.elegir(indice);
    this.cuenta()?.nativeElement.focus();
  }

  elegir(indice: string) {
    this.objetivo = indice;
    this.motivo = '';
    if (!indice) return this.borrador.limpiar();
    const m = this.miembros()[Number(indice)];
    this.operacion = !m.rol ? 'asignar' : m.activa ? '' : 'reactivar';
    this.rol = m.rol && this.roles.includes(m.rol) ? m.rol : '';
    this.dependenciaId = m.dependenciaId ?? m.dependenciaLaboralId ?? '';
    this.permisoPei = m.permisoPei ?? true;
    this.permisoPoa = m.permisoPoa ?? true;
    this.soloLectura = m.soloLectura ?? false;
    this.responsabilidad = m.responsabilidad ?? '';
    this.ajustarPermisos();
    this.borrador.limpiar();
  }

  get requiereArea() {
    return this.rol === 'DirectorArea' || this.rol === 'ResponsableArea';
  }

  get requierePerfil() {
    return this.operacion === 'asignar' || this.operacion === 'modificar';
  }

  cambiarRol(rol: string) {
    this.rol = rol;
    this.permisoPei = this.permisoPoa = rol !== 'AdministradorInstitucional';
    this.soloLectura = rol === 'Auditor';
    this.ajustarPermisos();
  }

  private ajustarPermisos() {
    if (this.rol === 'Auditor') this.soloLectura = true;
    if (this.rol === 'Involucrado') this.permisoPei = false;
    if (this.requiereArea || this.rol === 'Involucrado') this.permisoPoa = true;
  }

  get valida() {
    if (!this.objetivo || !this.operacion || !this.motivo.trim() || !this.puedeEscribir()) return false;
    const m = this.miembros()[Number(this.objetivo)];
    if (!m || (m.vinculoVigente === false && this.operacion !== 'deshabilitar')) return false;
    return !this.requierePerfil || (this.roles.includes(this.rol) && !!this.responsabilidad.trim() &&
      (!this.requiereArea || this.dependencias().some((d) => d.id === this.dependenciaId)) &&
      (this.permisoPei || this.permisoPoa || this.rol === 'AdministradorInstitucional'));
  }

  solicitar() {
    if (!this.valida || this.guardando()) return;
    const miembro = this.miembros()[Number(this.objetivo)];
    this.guardando.set(true);
    this.error.set('');
    this.mensaje.set('');
    this.http.post(base + '/solicitudes', {
      objetivoEmisor: miembro.emisor,
      objetivoSujeto: miembro.sujeto,
      operacion: this.operacion,
      motivo: this.motivo.trim(),
      ...(this.requierePerfil ? {
        rol: this.rol, dependenciaId: this.requiereArea ? this.dependenciaId : null,
        permisoPei: this.permisoPei, permisoPoa: this.permisoPoa, soloLectura: this.soloLectura,
        responsabilidad: this.responsabilidad.trim(),
      } : {}),
    }).pipe(takeUntil(this.session.contextChanged)).subscribe({
      next: () => {
        this.elegir('');
        this.mensaje.set('Solicitud enviada para aprobación.');
        this.cargarSolicitudes();
        this.guardando.set(false);
      },
      error: (e) => {
        this.error.set(e.error?.title ?? 'No se pudo enviar la solicitud. Verifica el estado de la cuenta.');
        this.guardando.set(false);
      },
    });
  }

  decidir(id: string, aprobar: boolean, observacion: string) {
    if (!this.esSuperadmin() || !this.puedeEscribir() || this.guardando()) return;
    this.guardando.set(true);
    this.error.set('');
    this.mensaje.set('');
    this.http.post(`${base}/solicitudes/${id}/decision`, { aprobar, observacion })
      .pipe(takeUntil(this.session.contextChanged)).subscribe({
        next: () => {
          delete this.observaciones[id];
          if (!this.borradorObservaciones.hayCambios()) this.borradorObservaciones.limpiar();
          this.mensaje.set(aprobar ? 'Solicitud aprobada y cambio aplicado.' : 'Solicitud rechazada.');
          this.cargarSolicitudes();
          this.bandeja.recargar();
          this.guardando.set(false);
        },
        error: (e) => {
          this.error.set(e.error?.title ?? 'No se pudo resolver la solicitud. Puede haber cambiado de estado.');
          this.guardando.set(false);
        },
      });
  }

  cargarSolicitudes(pagina = 1) {
    this.cargando.set(true);
    const url = base + '/solicitudes' + (pagina === 1 ? '' : '?pagina=' + pagina);
    this.http.get<Solicitud[]>(url, { observe: 'response' })
      .pipe(takeUntil(this.session.contextChanged)).subscribe({
        next: (response) => {
          this.solicitudes.set(response.body ?? []);
          for (const s of this.solicitudes()) if (s.estado !== 'pendiente') delete this.observaciones[s.id];
          this.hayMas.set(response.headers.get('X-Hay-Mas') === 'true');
          this.ultimaPagina.guardar(pagina);
          this.pagina.set(pagina);
          this.cargando.set(false);
        },
        error: () => {
          this.error.set('No se pudieron cargar las solicitudes de acceso.');
          this.cargando.set(false);
        },
      });
  }
}
