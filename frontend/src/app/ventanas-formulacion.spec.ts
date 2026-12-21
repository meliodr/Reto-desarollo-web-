import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from './auth/session';
import { VentanasFormulacionPage } from './ventanas-formulacion';

describe('VentanasFormulacionPage', () => {
  it('permite proponer desde UI y refleja la ventana guardada por API', () => {
    TestBed.configureTestingModule({
      imports: [VentanasFormulacionPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(Session).active.set({
      id: 'inst',
      nombre: 'Institución',
      rol: 'AnalistaPlanificacion',
      dependenciaId: null,
      modulos: { pei: true, poa: true },
    });
    const fixture = TestBed.createComponent(VentanasFormulacionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/v1/ventanas-formulacion').flush([]);
    fixture.componentInstance.inicio = 2500;
    fixture.componentInstance.fin = 2500;
    fixture.componentInstance.proponer();
    const post = http.expectOne('/api/v1/ventanas-formulacion');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ tipo: 'poa', anioInicio: 2500, anioFin: 2500 });
    post.flush({
      id: 'v1',
      tipo: 'poa',
      anioInicio: 2500,
      anioFin: 2500,
      estado: 'propuesta',
      comentario: null,
    });
    expect(fixture.componentInstance.windows()[0].id).toBe('v1');
    http.verify();
  });
});
