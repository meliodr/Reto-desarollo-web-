import { HttpErrorResponse, HttpEvent, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, finalize, shareReplay, tap, throwError } from 'rxjs';
import { Session } from './session';

const acciones: Record<string, string> = {
  aprobar: 'Aprobando', aprobar_tecnico: 'Aprobando la versión técnica',
  rechazar: 'Registrando rechazo', autorizar: 'Autorizando', cerrar: 'Cerrando',
  enviar: 'Enviando', remitir: 'Remitiendo', elevar: 'Elevando', devolver: 'Devolviendo',
  publicar: 'Publicando', observar: 'Registrando observación', presentar: 'Presentando',
  consolidar: 'Consolidando', validada: 'Validando evidencia', observada: 'Observando evidencia',
};

function descripcion(req: HttpRequest<unknown>) {
  const cuerpo = req.body as {accion?: string; estado?: string} | null;
  const ruta = req.url.split('?')[0];
  const recurso = ruta.includes('/poas') ? ' del POA' : ruta.includes('/pei') ? ' del PEI' : '';
  const accion = cuerpo?.accion || cuerpo?.estado || ruta.split('/').pop() || '';
  if (Object.hasOwn(acciones, accion)) return acciones[accion] + '…';
  if (ruta.endsWith('/cierres')) return 'Cerrando el trimestre…';
  if (ruta.endsWith('/cierre-anual')) return 'Consolidando el cierre anual…';
  if (ruta.endsWith('/avances')) return 'Registrando avance…';
  if (ruta.endsWith('/evidencias')) return 'Presentando evidencia…';
  if (req.method === 'DELETE') return 'Eliminando el registro…';
  return 'Guardando cambios' + recurso + '…';
}

interface Pendiente {
  ruta: string;
  metodo: string;
  accion: string;
  revisado: boolean;
}

@Injectable({providedIn:'root'})
export class Operaciones {
  readonly progreso = signal<string[]>([]);
  readonly pendientes = signal<Pendiente[]>([]);
  private readonly enCurso = new Map<string, Observable<HttpEvent<unknown>>>();

  constructor() {
    inject(Session).contextChanged.subscribe(() => {
      this.enCurso.clear();
      this.progreso.set([]);
      this.pendientes.set([]);
    });
  }

  reconocer(item: Pendiente) {
    if (item.revisado) this.pendientes.update(lista => lista.filter(x => x !== item));
  }

  observar(req: HttpRequest<unknown>, enviar: () => Observable<HttpEvent<unknown>>) {
    const ruta = req.url.split('?')[0];
    if (req.method === 'GET') {
      const anteriores = this.pendientes().filter(item =>
        item.ruta === ruta || item.ruta.startsWith(ruta + '/'));
      if (!anteriores.length) return enviar();
      return enviar().pipe(tap(event => {
        if (event instanceof HttpResponse) {
          this.pendientes.update(lista => lista.map(item =>
            anteriores.includes(item) ? {...item, revisado: true} : item));
        }
      }));
    }
    if (!['POST','PUT','PATCH','DELETE'].includes(req.method)) return enviar();
    const metodo = req.method;
    if (this.pendientes().some(item => item.ruta === ruta && item.metodo === metodo)) {
      return throwError(() => new HttpErrorResponse({status: 409, error: {
        title: 'Comprueba el estado del envío anterior antes de repetirlo.',
      }}));
    }

    // La clave solo vive mientras viaja la petición. No se retienen archivos ni cuerpos al terminar.
    const adjunto = req.body instanceof FormData || req.body instanceof Blob || req.body instanceof ArrayBuffer;
    const clave = adjunto ? crypto.randomUUID() :
      JSON.stringify([metodo, req.urlWithParams, req.headers.get('If-Match'), req.body]);
    const actual = this.enCurso.get(clave);
    if (actual) return actual;
    const mensaje = descripcion(req);
    const operacion = enviar().pipe(
      tap({error: (e: HttpErrorResponse) => {
        if (e.status === 0 || e.status === 408 || e.status >= 500 || e.status < 400) {
          this.pendientes.update(lista => [...lista, {ruta, metodo, accion: mensaje.replace(/…$/, ''), revisado: false}]);
        }
      }}),
      finalize(() => {
        if (this.enCurso.get(clave) !== operacion) return;
        this.enCurso.delete(clave);
        this.progreso.update(lista => lista.filter((_, i) => i !== lista.indexOf(mensaje)));
      }),
      shareReplay({bufferSize:1, refCount:true}),
    );
    this.enCurso.set(clave, operacion);
    this.progreso.update(lista => [...lista, mensaje]);
    return operacion;
  }
}

export const operacionesInterceptor: HttpInterceptorFn = (req, next) => {
  // Ventanas reconcilia inmediatamente con su propia lista, sin recargar la página.
  if (!req.url.startsWith('/api/v1/') || req.url.startsWith('/api/v1/ventanas-formulacion') ||
      req.url.endsWith('/continuidades/saldo-continuidad') ||
      req.url.includes('/previsualiz') || req.url.includes('/validar-excel')) return next(req);
  return inject(Operaciones).observar(req, () => next(req));
};
