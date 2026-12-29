import { Type } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BorradoresMemoria } from './auth/borradores-memoria';
import { Session } from './auth/session';
import { Calendario } from './calendario';
import { Accesos } from './cuenta/accesos';
import { BandejaService } from './cuenta/bandeja';
import { GestionInstitucional } from './cuenta/gestion-institucional';
import { ConformidadesParticipacion } from './poa/conformidades-participacion';
import { MisActividades } from './poa/mis-actividades';
import { PoaAlineacion } from './poa/poa-alineacion';
import { PoaCambiosParticipacion } from './poa/poa-cambios-participacion';
import { PoaEjecucion } from './poa/poa-ejecucion';
import { PoaIncorporaciones } from './poa/poa-incorporaciones';
import { PoaParticipaciones } from './poa/poa-participaciones';
import { VentanasFormulacionPage } from './ventanas-formulacion';

/** Cada pantalla conserva lo escrito al salir y volver, y lo olvida cuando el servidor lo confirma. */
function preparar(rol: string) {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    { provide: BandejaService, useValue: { recargar() {} } },
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'plan' }) } } }] });
  TestBed.inject(Session).active.set({ id: 'a', nombre: 'Centro', rol, dependenciaId: null, modulos: { pei: true, poa: true } });
  const http = TestBed.inject(HttpTestingController);
  const abrir = <T>(tipo: Type<T>, respuestas: Record<string, unknown>, entradas: Record<string, unknown> = {}) => {
    const f = TestBed.createComponent(tipo);
    for (const [k, v] of Object.entries(entradas)) f.componentRef.setInput(k, v);
    f.detectChanges();
    responder(respuestas);
    f.detectChanges();
    return f;
  };
  const responder = (respuestas: Record<string, unknown>) => {
    for (const [url, cuerpo] of Object.entries(respuestas)) {
      for (const r of http.match(x => x.method === 'GET' && x.url === url)) r.flush(cuerpo as object);
    }
  };
  return { http, abrir, responder, hay: () => TestBed.inject(BorradoresMemoria).hay() };
}
const texto = (f: ComponentFixture<unknown>) => (f.nativeElement as HTMLElement).textContent ?? '';
const boton = (f: ComponentFixture<unknown>, nombre: string) =>
  [...(f.nativeElement as HTMLElement).querySelectorAll('button')].find(b => b.textContent?.includes(nombre))!;
const escribir = (f: ComponentFixture<unknown>, selector: string, valor: string) => {
  const campo = (f.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
  campo.value = valor;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
};

it('calendario: corregir el año mantiene lo escrito y solo un envío confirmado lo limpia', () => {
  const { http, abrir, responder, hay } = preparar('AdministradorInstitucional');
  const datos = { '/api/v1/calendario': [], '/api/v1/calendario/eventos': [] };
  const f = abrir(Calendario, datos), c = f.componentInstance;
  c.trimestres[1].limiteEntrega = '2027-06-21T16:00:00-04:00';
  c.anio = null as unknown as number; c.prepararTrimestres();
  c.anio = 2027; c.prepararTrimestres();
  expect(c.trimestres.map(t => t.periodo)).toEqual(['2027-01-01', '2027-04-01', '2027-07-01', '2027-10-01']);
  expect(c.trimestres[1].limiteEntrega).toContain('2027-06-21');
  c.periodo = '2027-01-01'; c.zona = 'America/Santo_Domingo';
  c.entrega = c.inicio = c.limite = '2027-03-21T16:00:00-04:00';
  f.destroy();

  const vuelta = abrir(Calendario, datos), v = vuelta.componentInstance;
  expect(v.anio).toBe(2027);
  v.proponer();
  http.expectOne({ url: '/api/v1/calendario', method: 'POST' }).flush({ title: 'Fechas fuera del trimestre' }, { status: 422, statusText: 'x' });
  expect(v.entrega).toContain('2027-03-21');
  v.proponer();
  http.expectOne({ url: '/api/v1/calendario', method: 'POST' }).flush({});
  vuelta.detectChanges(); responder(datos); vuelta.detectChanges();
  expect(texto(vuelta)).toContain('Ajuste propuesto');
  expect(v.entrega).toBe('');
  // El otro formulario sigue pendiente.
  expect(v.trimestres[1].limiteEntrega).toContain('2027-06-21');
  expect(hay()).toBe(true);
  boton(vuelta, 'Descartar borrador').click();
  expect(hay()).toBe(false);
});

it('calendario: una confirmación tardía no borra el texto escrito después del envío', () => {
  const { http, abrir, hay } = preparar('AdministradorInstitucional');
  const datos = { '/api/v1/calendario': [], '/api/v1/calendario/eventos': [] };
  const f = abrir(Calendario, datos), c = f.componentInstance;
  c.periodo = '2027-01-01';
  c.zona = 'America/Santo_Domingo';
  c.entrega = c.inicio = c.limite = '2027-03-21T16:00:00-04:00';
  c.proponer();
  const envio = http.expectOne({ url: '/api/v1/calendario', method: 'POST' });
  c.feriados = '2027-01-21';
  envio.flush({});
  expect(c.feriados).toBe('2027-01-21');
  expect(hay()).toBe(true);
  f.destroy();
  expect(abrir(Calendario, datos).componentInstance.feriados).toBe('2027-01-21');
});

it('calendario: mantiene el año pendiente y las ediciones posteriores al envío anual', () => {
  const { http, abrir, hay } = preparar('AdministradorInstitucional');
  const datos = { '/api/v1/calendario': [], '/api/v1/calendario/eventos': [] };
  const f = abrir(Calendario, datos), c = f.componentInstance;
  c.anio = new Date().getFullYear() + 1;
  c.prepararTrimestres();
  c.periodo = '2027-01-01';
  c.zona = 'America/Santo_Domingo';
  c.entrega = c.inicio = c.limite = '2027-03-21T16:00:00-04:00';
  c.proponer();
  http.expectOne({ url: '/api/v1/calendario', method: 'POST' }).flush({});
  expect(hay()).toBe(true);
  for (const t of c.trimestres) {
    t.limiteEntrega = t.inicioSolicitudes = t.limiteSolicitudes = t.periodo + 'T16:00:00-04:00';
  }
  c.proponerAnual();
  const envio = http.expectOne({ url: '/api/v1/calendario/anual', method: 'POST' });
  c.trimestres[0].feriados = c.anio + '-01-21';
  envio.flush({});
  expect(c.trimestres[0].feriados).toBe(c.anio + '-01-21');
  expect(hay()).toBe(true);
});

it('calendario: un fallo de consulta permite reintentar', () => {
  const { http, abrir, responder } = preparar('Auditor');
  const f = abrir(Calendario, {});
  http.expectOne('/api/v1/calendario').flush({}, { status: 503, statusText: 'x' });
  f.detectChanges();
  boton(f, 'Reintentar').click();
  f.detectChanges(); responder({ '/api/v1/calendario': [] }); f.detectChanges();
  expect(texto(f)).toContain('No hay calendarios registrados');
});

it('accesos: recupera la solicitud por persona, no por posición, y descarta una acción que ya no procede', () => {
  const { abrir, hay } = preparar('AdministradorInstitucional');
  const base = '/api/v1/administracion/accesos';
  const ana = { emisor: 'idp', sujeto: 'ana', rol: 'Auditor', activa: true, vinculoVigente: true };
  const luis = { ...ana, sujeto: 'luis' };
  const con = (miembros: object[]) => ({ [base + '/miembros']: miembros, [base + '/solicitudes']: [], '/api/v1/organizacion': { dependencias: [] } });
  const f = abrir(Accesos, con([ana, luis])), c = f.componentInstance;
  c.elegir('1');
  expect(hay()).toBe(false);
  c.operacion = 'deshabilitar'; c.motivo = 'Cambio de puesto';
  f.destroy();
  const movida = abrir(Accesos, con([luis, ana]));
  expect(movida.componentInstance.objetivo).toBe('0');
  expect(movida.componentInstance.operacion).toBe('deshabilitar');
  movida.destroy();
  const inactiva = abrir(Accesos, con([ana, { ...luis, activa: false }]));
  expect(inactiva.componentInstance.motivo).toBe('Cambio de puesto');
  expect(inactiva.componentInstance.operacion).toBe('reactivar');
  inactiva.destroy();
  const ausente = abrir(Accesos, con([ana]));
  expect(ausente.componentInstance.objetivo).toBe('');
  expect(texto(ausente)).toContain('ya no figura');
});

it('gestión: volver a cargar conserva la propuesta y avisa si el valor cambió', () => {
  const { abrir, responder } = preparar('AdministradorInstitucional');
  const url = '/api/v1/administracion/catalogos';
  const lote = { tipo: 'unidad', codigo: 'lote', nombre: 'Lote', valor: null, revision: 2, activo: true };
  const f = abrir(GestionInstitucional, { [url]: { valores: [lote], solicitudes: [] } }), c = f.componentInstance;
  boton(f, 'Proponer cambio').click();
  c.motivo = 'Sin uso';
  const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
  boton(f, 'Proponer cambio').click();
  expect(confirmar).toHaveBeenCalledOnce();
  confirmar.mockRestore();
  expect(c.motivo).toBe('Sin uso');
  boton(f, 'Volver a cargar').click();
  responder({ [url]: { valores: [{ ...lote, revision: 3 }], solicitudes: [] } });
  f.detectChanges();
  expect(c.motivo).toBe('Sin uso');
  expect(c.propuesta.revision).toBe(2);
  expect(texto(f)).toContain('Este valor cambió en el catálogo');
});

it('conformidades: exige motivo para denegar, lo conserva y no muestra éxito junto a un error', () => {
  const { http, abrir, hay } = preparar('DirectorArea');
  const url = '/api/v1/conformidades-participacion';
  const x = { objeto: 'propuesta', id: 'x', producto: 'P', actividades: 'A', tipo: 'agregar', anio: 2026, area: 'TI' };
  const f = abrir(ConformidadesParticipacion, { [url]: [x] });
  expect(boton(f, 'Denegar').disabled).toBe(true);
  escribir(f, '#motivo-x', 'Sin disponibilidad');
  f.destroy();
  const v = abrir(ConformidadesParticipacion, { [url]: [x] });
  v.componentInstance.mensaje.set('Conformidad registrada.');
  v.detectChanges();
  expect(boton(v, 'Denegar').disabled).toBe(false);
  boton(v, 'Denegar').click();
  http.expectOne(url + '/propuesta/x').flush({ title: 'Ya decidida' }, { status: 409, statusText: 'x' });
  v.detectChanges();
  expect(texto(v)).toContain('Ya decidida');
  expect(texto(v)).not.toContain('Conformidad registrada.');
  boton(v, 'Denegar').click();
  const envio = http.expectOne(url + '/propuesta/x');
  expect(envio.request.body).toEqual({ conforme: false, motivo: 'Sin disponibilidad' });
  envio.flush({});
  expect(hay()).toBe(false);
});

it('ventanas e incorporaciones: las decisiones se conservan sin preguntar al salir', () => {
  const { abrir } = preparar('AdministradorInstitucional');
  const confirmar = vi.spyOn(window, 'confirm');
  const ventana = { id: 'v', tipo: 'poa', anioInicio: 2026, anioFin: 2026, estado: 'propuesta', comentario: null };
  const url = '/api/v1/ventanas-formulacion';
  const f = abrir(VentanasFormulacionPage, { [url]: [ventana] });
  f.componentInstance.comments['v'] = 'Revisar fechas';
  expect(f.componentInstance.canLeave()).toBe(true);
  f.destroy();
  expect(abrir(VentanasFormulacionPage, { [url]: [ventana] }).componentInstance.comments).toEqual({ v: 'Revisar fechas' });

  TestBed.inject(Session).active.update(a => ({ ...a!, rol: 'DirectorArea' }));
  const inc = '/api/v1/poas/plan/incorporaciones';
  const fila = { id: 'i', producto: 'P', estado: 'presentada', propia: false, correcciones: [], decisiones: [] };
  const datos = { [inc]: [fila], '/api/v1/poas/plan/alineacion': { ejes: [] } };
  const g = abrir(PoaIncorporaciones, datos);
  g.componentInstance.edicion('i').motivo = 'Falta medio';
  expect(g.componentInstance.canLeave()).toBe(true);
  g.destroy();
  const decidida = abrir(PoaIncorporaciones, datos);
  expect(decidida.componentInstance.edicion('i').motivo).toBe('Falta medio');
  decidida.destroy();
  // Si otra persona ya la resolvió, el motivo deja de aplicarse.
  expect(abrir(PoaIncorporaciones, { ...datos, [inc]: [{ ...fila, estado: 'rechazada' }] }).componentInstance.ediciones.size).toBe(0);
  expect(confirmar).not.toHaveBeenCalled();
  confirmar.mockRestore();
});

it('incorporaciones: espera la consulta antes de abrir una propuesta y permite reintentar sin perder la copia', () => {
  const { abrir, http } = preparar('ResponsableArea');
  const url = '/api/v1/poas/plan/incorporaciones';
  const ejes = { '/api/v1/poas/plan/alineacion': { ejes: [] } };
  const primera = abrir(PoaIncorporaciones, { ...ejes, [url]: [] });
  boton(primera, 'Formular producto').click();
  primera.componentInstance.nombre = 'Plan de visitas';
  primera.destroy();

  const vuelta = abrir(PoaIncorporaciones, ejes);
  expect(boton(vuelta, 'Formular producto')).toBeUndefined();
  http.expectOne(url).flush({}, { status: 503, statusText: 'No disponible' });
  vuelta.detectChanges();
  expect(boton(vuelta, 'Formular producto')).toBeUndefined();
  boton(vuelta, 'Reintentar').click();
  http.expectOne(url).flush([]);
  vuelta.detectChanges();
  expect(vuelta.componentInstance.formOpen()).toBe(true);
  expect(vuelta.componentInstance.nombre).toBe('Plan de visitas');
  http.verify();
});

it('programación: volver a montar los formularios secundarios no borra lo escrito', () => {
  const { http, abrir, hay } = preparar('ResponsableArea');
  const persona = { emisor: 'idp', sujeto: 'ana' }, unidades = [{ id: 'u', nombre: 'TI' }];
  const participar = { url: '/plan', etag: '"1"', actividadId: 'x', actividad: 'X', participaciones: [], involucrados: [persona], unidades, editable: true };
  const f = abrir(PoaParticipaciones, {}, participar);
  f.componentInstance.persona = f.componentInstance.clave(persona);
  f.componentInstance.unidadOrigenId = 'u';
  f.componentInstance.responsabilidad = 'Revisar actas';
  f.destroy();
  const otra = abrir(PoaParticipaciones, {}, { ...participar, actividadId: 'y' });
  expect(otra.componentInstance.responsabilidad).toBe('');
  otra.destroy();
  const v = abrir(PoaParticipaciones, {}, { ...participar, etag: '"2"' });
  expect(v.componentInstance.responsabilidad).toBe('Revisar actas');
  v.componentInstance.proponer();
  const envio = http.expectOne('/plan/participaciones');
  expect(envio.request.headers.get('If-Match')).toBe('"2"');
  envio.flush({});
  v.destroy();
  expect(hay()).toBe(false);

  const cambio = { url: '/plan', productoId: 'p', producto: 'P', actividades: [{ id: 'x', nombre: 'X' }, { id: 'y', nombre: 'Y' }], cambios: [],
    participantes: [], involucrados: [persona], unidades, puedeSolicitar: true };
  const g = abrir(PoaCambiosParticipacion, {}, cambio);
  g.componentInstance.justificacion = 'Relevo'; g.componentInstance.alternar('x'); g.componentInstance.alternar('y');
  g.destroy();
  const w = abrir(PoaCambiosParticipacion, {}, { ...cambio, actividades: [{ id: 'x', nombre: 'X' }] });
  expect(w.componentInstance.justificacion).toBe('Relevo');
  expect([...w.componentInstance.seleccion]).toEqual(['x']);
  expect(w.nativeElement.querySelector('details').open).toBe(true);
  w.componentInstance.vaciar(); w.destroy();

  const alineacion = { peiVersionId: 'v', ejes: [{ id: 'e', nombre: 'E', activo: true, orden: 1, objetivos: [] }],
    productos: [{ productoId: 'p', producto: 'P', ejeId: null, objetivoId: null, hallazgos: [], sugerencias: [], historial: [], pendiente: true }] };
  const entradas = { url: '/plan', productos: [{ id: 'p', estado: 'borrador' }], puedeResolver: true };
  const h = abrir(PoaAlineacion, { '/plan/alineacion': alineacion }, entradas);
  h.componentInstance.formularios['p'].motivo = 'Equivale';
  h.componentInstance.formularios['p'].correcto = 'retirado';
  h.destroy();
  const z = abrir(PoaAlineacion, { '/plan/alineacion': alineacion }, entradas);
  expect(z.componentInstance.formularios['p']).toMatchObject({ motivo: 'Equivale', correcto: '' });
});

it('Mis actividades: conserva el avance al consultar el perfil y ante un fallo pasajero', () => {
  const { http, abrir, hay } = preparar('Involucrado');
  const url = '/api/v1/mis-actividades';
  const asignacion = { poaId: 'plan', actividadId: 'x', anio: 2026, producto: 'P', nombre: 'Taller', unidad: 'acta', puedeAvanzar: true, puedeEvidenciar: false, responsabilidad: null, avances: [] };
  const f = abrir(MisActividades, { [url]: [asignacion] });
  for (const [campo, valor] of [['mes', '2026-03'], ['valor', '1'], ['resultado', 'Taller hecho']]) escribir(f, `[name=${campo}]`, valor);
  f.destroy();
  const v = abrir(MisActividades, { [url]: [asignacion] });
  expect(texto(v)).toContain('Recuperamos lo que habías escrito');
  v.componentInstance.cargar();
  http.expectOne(url).flush({}, { status: 503, statusText: 'x' });
  v.detectChanges();
  expect(v.nativeElement.querySelector('[name=resultado]').value).toBe('Taller hecho');
  boton(v, 'Registrar avance').click();
  const envio = http.expectOne('/api/v1/poas/plan/ejecucion/avances');
  expect(envio.request.body).toMatchObject({ actividadId: 'x', periodo: '2026-03-01', valor: 1, resultado: 'Taller hecho' });
  envio.flush({});
  http.expectOne(url).flush([]);
  expect(hay()).toBe(false);
});

it('ejecución: solo pregunta por lo que no puede conservar', () => {
  const { abrir, responder } = preparar('ResponsableArea');
  const url = '/api/v1/poas/plan/ejecucion';
  const datos = { [url]: { avances: [], cierres: [], regularizaciones: [] }, [url + '/cierre-anual']: null,
    '/api/v1/poas/plan/programacion': { actividades: [{ id: 'x', nombre: 'X' }], productos: [] } };
  const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const f = abrir(PoaEjecucion, datos);
  escribir(f, '.registro-avance [name=resultado]', 'Parcial');
  const actividad = f.nativeElement.querySelector('.registro-avance [name=actividadId]');
  actividad.value = 'x';
  actividad.dispatchEvent(new Event('change', { bubbles: true }));
  expect(f.componentInstance.canLeave()).toBe(true);
  f.destroy();
  // La lista de actividades llega después: mientras tanto se muestra un campo de texto provisional.
  const { ['/api/v1/poas/plan/programacion']: programacion, ...ejecucion } = datos;
  const v = abrir(PoaEjecucion, ejecucion);
  expect(v.nativeElement.querySelector('.registro-avance [name=actividadId]').tagName).toBe('INPUT');
  responder({ '/api/v1/poas/plan/programacion': programacion });
  v.detectChanges();
  expect(v.nativeElement.querySelector('.registro-avance select').value).toBe('x');
  expect(v.nativeElement.querySelector('.registro-avance [name=resultado]').value).toBe('Parcial');
  v.destroy();
  TestBed.inject(Session).active.update(a => ({ ...a!, rol: 'DirectorPlanificacion' }));
  const d = abrir(PoaEjecucion, datos);
  escribir(d, '[aria-label="Cerrar trimestre"] input', '2026-01-01');
  expect(d.componentInstance.canLeave()).toBe(false);
  expect(confirmar).toHaveBeenCalledOnce();
  confirmar.mockRestore();
});
