import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PeiMapaApi } from './pei-mapa-api';
import { PeiSeguimiento } from './pei-seguimiento';

it('filtra por estado del intento vigente sin perder las observaciones históricas', async () => {
  const paramMap = convertToParamMap({ id: 'plan', versionId: 'version' });
  TestBed.configureTestingModule({
    imports: [PeiSeguimiento],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { paramMap: of(paramMap), snapshot: { paramMap } } },
      { provide: PeiMapaApi, useValue: { consultar: () => of({ ejes: [] }) } },
    ],
  });
  const fixture = TestBed.createComponent(PeiSeguimiento);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  const row = { eje: 'Servicios', objetivoCodigo: 'O1', inicio: '2026-04-01', fin: '2026-06-30',
    registradaEn: '2026-06-30T12:00:00Z', unidad: 'unidades', valor: '36', meta: '40',
    evidenciaUrl: 'https://example.com/acta' };
  http.expectOne('/api/v1/pei-versiones/version/seguimiento').flush([
    { ...row, id: 'vigente', indicadorId: 'a', indicador: 'Cobertura', estado: 'validada' },
    { ...row, id: 'anterior', indicadorId: 'a', indicador: 'Cobertura', estado: 'observada' },
    { ...row, id: 'pendiente', indicadorId: 'b', indicador: 'Atención', estado: 'pendiente' },
  ]);
  fixture.detectChanges();
  await fixture.whenStable();
  const root: HTMLElement = fixture.nativeElement;
  const select = root.querySelector<HTMLSelectElement>('#med-estado');
  expect(select).not.toBeNull();
  select!.value = 'validada';
  select!.dispatchEvent(new Event('change'));
  fixture.detectChanges();
  expect(root.textContent).toContain('Cobertura');
  expect(root.textContent).toContain('Historial de intentos (1)');
  expect(root.textContent).toContain('1 de 1 mediciones validadas');
  expect(root.textContent).not.toContain('Atención');
  select!.value = 'observada';
  select!.dispatchEvent(new Event('change'));
  fixture.detectChanges();
  expect(root.textContent).toContain('No hay mediciones que coincidan con los filtros.');
  expect(root.textContent).not.toContain('Cobertura');
  http.verify();
});
