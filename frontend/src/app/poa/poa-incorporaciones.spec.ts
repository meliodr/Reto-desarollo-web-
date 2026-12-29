import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { Session } from '../auth/session';
import { TestBed } from '@angular/core/testing';
import { PoaIncorporaciones } from './poa-incorporaciones';

function montar() {
  TestBed.configureTestingModule({
    imports: [PoaIncorporaciones],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'poa-1' } } } }],
  });
  const fixture = TestBed.createComponent(PoaIncorporaciones);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne('/api/v1/poas/poa-1/incorporaciones').flush([]);
  TestBed.inject(Session).active.set({id:'inst',nombre:'Institución',rol:'ResponsableArea',dependenciaId:'area',modulos:{pei:true,poa:true}});
  http.expectOne('/api/v1/poas/poa-1/alineacion').flush({ ejes: [{ id: 'eje-1', nombre: 'Servicios digitales', activo: true }] });
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

it('presenta controles etiquetados y tabla de programación mensual para el responsable', () => {
  const { fixture, http, el } = montar();
  expect(el.querySelector('h1')?.textContent).toContain('Incorporaciones');
  const button = [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Formular producto'))!;
  button.click(); fixture.detectChanges();
  expect(el.querySelector('label[for="inc-axis"]')?.textContent).toContain('Eje del PEI');
  expect(el.querySelectorAll('fieldset label').length).toBe(12);
  expect(fixture.componentInstance.unidad).toBe('unidad');
  expect(fixture.componentInstance.meses.every(m => m === null)).toBe(true);
  expect(el.querySelector('[role="alert"]')).toBeNull();
  http.verify();
});
