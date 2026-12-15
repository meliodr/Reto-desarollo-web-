import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {RevisionExcelPoa} from './revision-excel-poa';

it('muestra ambas filas, permite corregirlas e invalida la comprobación al editar', async () => {
  TestBed.configureTestingModule({imports: [RevisionExcelPoa], providers: [provideHttpClient(), provideHttpClientTesting()]});
  const fixture = TestBed.createComponent(RevisionExcelPoa);
  const http = TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('url', '/api/poas/1');
  fixture.componentRef.setInput('etag', '"r1"');
  fixture.componentRef.setInput('responsables', []);
  fixture.detectChanges();
  const fila = {codigo: '8', actividad: '', unidad: 'unidad', meta: '1', meses: ['1', ...Array(11).fill(null)], responsable: 'Cargo'};
  http.expectOne('/api/poas/1/excel').flush({id: 'carga', confirmada: false, revision: {
    institucion: 'Institución', area: 'Área', periodo: '2026', incidencias: [],
    filas: [{...fila, filaExcel: 19, producto: 'Producto 8 primero'}, {...fila, filaExcel: 20, producto: 'Producto 8 segundo'}],
  }});
  fixture.detectChanges(); await fixture.whenStable();
  const view: HTMLElement = fixture.nativeElement;
  expect(view.textContent).toContain('Fila 19 · Producto 8 primero');
  expect(view.textContent).toContain('Fila 20 · Producto 8 segundo');
  const button = Array.from(view.querySelectorAll('button')).find(b => b.textContent?.includes('Comprobar'))!;
  button.click(); fixture.detectChanges();
  expect(view.textContent).toContain('Numeración repetida en filas 19, 20');
  expect(view.textContent).toContain('Especifica la actividad');
  const inputs = view.querySelectorAll<HTMLInputElement>('fieldset input');
  inputs[0].value = '9'; inputs[0].dispatchEvent(new Event('input'));
  fixture.detectChanges();
  expect(view.textContent).not.toContain('Comprobación de códigos, actividades y metas:');
  button.click(); fixture.detectChanges();
  expect(view.textContent).not.toContain('Numeración repetida en filas 19, 20');
  expect(view.textContent).toContain('Especifica la actividad');
  http.verify();
});
