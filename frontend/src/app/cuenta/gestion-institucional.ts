import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { Institucion, Session } from '../auth/session';
import { BandejaService } from './bandeja';

const instituciones = '/api/v1/administracion/instituciones';
const catalogos = '/api/v1/administracion/catalogos';

interface Configuracion {
  id: string;
  revision: number;
  activa: boolean;
  pei: boolean;
  poa: boolean;
  zona: string;
  desde: string | null;
  hasta: string | null;
  suspendida: boolean;
  motivo: string;
}
interface Registro {
  actual: Omit<Configuracion, 'motivo'> & {
    nombre: string;
    vigente: boolean;
    motivo: string | null;
  };
  administradores?: { sujeto: string; nombre: string }[];
  disponibles: { id: string; nombre: string }[];
}
interface Valor {
  tipo: 'unidad' | 'insumo' | 'parametro';
  codigo: string;
  nombre: string;
  valor: string | null;
  activo: boolean;
  revision: number;
}
interface Solicitud extends Omit<Valor, 'revision'> {
  id: string;
  anterior: Omit<Valor, 'tipo' | 'codigo'> | null;
  estado: 'pendiente' | 'consultada' | 'aprobada' | 'rechazada';
  motivo: string;
  solicitante: string;
  creadaEn: string;
  consulta: string | null;
  consultor: string | null;
  consultadaEn: string | null;
  decision: string | null;
  decisor: string | null;
  decididaEn: string | null;
}
interface Catalogo {
  valores: Valor[];
  solicitudes: Solicitud[];
}
function nuevoValor(): Valor {
  return { tipo: 'unidad', codigo: '', nombre: '', valor: null, activo: true, revision: 0 };
}

@Component({
  imports: [DatePipe, FormsModule],
  templateUrl: './gestion-institucional.html',
  styleUrl: './gestion-institucional.css',
})
export class GestionInstitucional {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly bandeja = inject(BandejaService);
  readonly rol = this.session.active()?.rol;
  readonly escritura = !this.session.active()?.soloLectura;
  readonly tipos = { unidad: 'Unidad de medida', insumo: 'Insumo', parametro: 'Parámetro' };
  readonly registro = signal<Registro | null>(null);
  readonly catalogo = signal<Catalogo | null>(null);
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly mensaje = signal('');
  configuracion?: Configuracion;
  nombreNuevo = '';
  administrador = '';
  areas = 'Planificación\nTecnología\nAdministración y Finanzas\nRecursos Humanos';
  propuesta = nuevoValor();
  motivo = '';

  constructor() {
    this.actualizar();
  }

  actualizar() {
    this.error.set('');
    this.mensaje.set('');
    this.editar();
    this.leerCatalogos();
    if (this.rol === 'SuperAdministrador') this.leerRegistro();
  }

  private leerRegistro() {
    this.http.get<Registro>(instituciones).subscribe({
      next: (registro) => {
        this.registro.set(registro);
        this.seleccionar(registro.actual.id);
      },
      error: () =>
        this.error.set('No se pudo consultar la suscripción. Vuelve a cargar los datos.'),
    });
  }

  seleccionar(id: string) {
    const actual = this.registro()!.actual;
    const alta = id !== actual.id;
    this.configuracion = {
      id,
      revision: alta ? 0 : actual.revision,
      activa: !alta && actual.activa,
      pei: !alta && actual.pei,
      poa: !alta && actual.poa,
      suspendida: !alta && actual.suspendida,
      desde: alta ? null : actual.desde,
      hasta: alta ? null : actual.hasta,
      zona: alta ? 'America/Santo_Domingo' : actual.zona,
      motivo: '',
    };
  }

  guardar(config: Configuracion) {
    const alta = config.revision === 0;
    const nombre = this.registro()?.disponibles.find((i) => i.id === config.id)?.nombre;
    if (alta && !nombre) return;
    const body = { ...config, desde: config.desde || null, hasta: config.hasta || null };
    this.enviar(this.http.request(alta ? 'POST' : 'PUT', instituciones, { body }), () => {
      this.mensaje.set(
        alta
          ? `Alta registrada: ${nombre}. Selecciónala en Institución activa para revisar la suscripción.`
          : 'Se guardaron la suscripción y los módulos.',
      );
      this.refrescarInstituciones();
    });
  }

  crearGenerica() {
    const nombre = this.nombreNuevo.trim();
    const areas = this.areas.split('\n').map((a) => a.trim()).filter(Boolean);
    if (!nombre || !this.registro()?.administradores?.some((a) => a.sujeto === this.administrador)
        || !areas.length || areas.length > 30 || areas.some((a) => a.length > 150)
        || new Set(areas.map((a) => a.toLowerCase())).size !== areas.length) {
      this.mensaje.set('');
      this.error.set('Indica nombre, administrador y de 1 a 30 áreas de hasta 150 caracteres sin repetir.');
      return;
    }
    this.enviar(this.http.post(instituciones + '/generica', { nombre, administrador: this.administrador, areas }), () => {
      this.mensaje.set(`Institución creada: ${nombre}. Selecciónala en Institución activa.`);
      this.nombreNuevo = this.administrador = '';
      this.refrescarInstituciones();
    });
  }

  private refrescarInstituciones() {
    this.registro.set(null);
    this.configuracion = undefined;
    this.leerRegistro();
    // La lista de membresías y sus permisos los determina el servidor.
    this.http.get<{ instituciones: Institucion[] }>('/api/v1/sesion').subscribe({
      next: ({ instituciones }) => {
        this.session.institutions.set(instituciones);
        const activa = instituciones.find((i) => i.id === this.session.active()?.id);
        if (activa) this.session.active.set(activa);
      },
      error: () => this.error.set('Recarga la página para actualizar tus instituciones.'),
    });
  }

  private leerCatalogos() {
    this.http.get<Catalogo>(catalogos).subscribe({
      next: (respuesta) => this.catalogo.set(respuesta),
      error: () =>
        this.error.set('No se pudieron consultar los catálogos. Vuelve a cargar los datos.'),
    });
  }

  editar(valor: Valor = nuevoValor()) {
    this.propuesta = { ...valor };
    this.motivo = '';
  }

  proponer() {
    const body = {
      ...this.propuesta,
      valor: this.propuesta.tipo === 'parametro' ? this.propuesta.valor : null,
      motivo: this.motivo.trim(),
    };
    this.enviar(this.http.post(catalogos, body), () => {
      this.mensaje.set('Propuesta enviada al Director de Planificación.');
      this.editar();
      this.leerCatalogos();
    });
  }

  resolver(id: string, nota: string, aprobar?: boolean) {
    const comentario = nota.trim();
    if (!comentario) return;
    const consulta = aprobar === undefined;
    const body = consulta ? { comentario } : { comentario, aprobar };
    const url = catalogos + '/' + id + (consulta ? '/consulta' : '/decision');
    this.enviar(this.http.post(url, body), () => {
      this.mensaje.set(
        consulta
          ? 'Consulta registrada.'
          : aprobar
            ? 'Cambio aprobado y aplicado.'
            : 'Propuesta rechazada.',
      );
      this.leerCatalogos();
      this.bandeja.recargar();
    });
  }

  private enviar(peticion: Observable<unknown>, alGuardar: () => void) {
    if (!this.escritura || this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.mensaje.set('');
    peticion.subscribe({
      next: () => {
        this.ocupado.set(false);
        alGuardar();
      },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        this.error.set(
          e.error?.title || 'No se pudo guardar el cambio. Revisa tus permisos y la conexión.',
        );
      },
    });
  }
}
