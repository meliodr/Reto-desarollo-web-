import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PeiExcel } from './pei-excel';

it('identifica cada fila y campo al corregir el PEI sin perder las ediciones', () => {
  TestBed.configureTestingModule({
    imports: [PeiExcel], providers: [provideHttpClient(), provideHttpClientTesting()]
  });
  const fixture = TestBed.createComponent(PeiExcel);
  const http = TestBed.inject(HttpTestingController);
  const url = '/api/v1/peis/plan/excel';
  fixture.componentRef.setInput('peiId', 'plan');
  fixture.detectChanges();
  const objetivo = { fila: 6, eje: '', codigo: '1', nombre: 'Objetivo', resultado: '', indicador: '', linea: 'Acción' };
  http.expectOne(url).flush({
    id: 'carga', confirmada: false, revision: { objetivos: [objetivo], incidencias: [] }
  });
  fixture.detectChanges();
  const editor = fixture.componentInstance;
  editor.items[0].eje = 'Nuevo eje';
  fixture.nativeElement.querySelector('button').click();
  http.expectOne(url + '/carga/confirmar').flush({
    errors: { 'fila 6: resultado': ['Falta un dato.'], 'fila 6: indicador': ['Completa el indicador.'] }
  }, { status: 400, statusText: 'Bad Request' });
  fixture.detectChanges();
  const alerta = fixture.nativeElement.querySelector('[role="alert"]').textContent;
  expect(alerta).toContain('fila 6: resultado · Falta un dato.');
  expect(alerta).toContain('fila 6: indicador · Completa el indicador.');
  expect(editor.items[0].eje).toBe('Nuevo eje');
  expect(editor.data()?.confirmada).toBe(false);
  expect(fixture.nativeElement.querySelector('button').disabled).toBe(false);
  http.verify();
});
