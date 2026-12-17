import { Type } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { activateAnalyst } from '../../testing/membresia';
import { PeiEstructura } from './pei-estructura';
import { PeiPoas } from './pei-poas';

const indicador = (id: string, meta: string) => ({
  id,
  nombre: `Indicador ${id}`,
  formula: null,
  unidad: 'porcentaje',
  lineaBase: '0',
  meta,
  frecuencia: 'Trimestral',
  sentido: null,
  metodoCalculo: null,
  listoParaMedir: true,
  revision: 1,
});
const objetivo = (id: string, activo: boolean, indicadores: unknown[]) => ({
  id,
  codigo: id.toUpperCase(),
  nombre: `Objetivo ${id}`,
  descripcion: 'Descripción',
  resultadoEsperado: 'Resultado',
  lineaAccion: 'Línea',
  activo,
  revision: 1,
  indicadores,
  riesgos: [],
});

function setup<T>(component: Type<T>, inputs: Record<string, unknown>) {
  TestBed.configureTestingModule({
    imports: [component],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  activateAnalyst();
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController) };
}

describe('estructura estratégica del PEI', () => {
  it('muestra ejes, objetivos e indicadores en orden y omite los inactivos', () => {
    const { fixture, http } = setup(PeiEstructura, { peiId: 'pei-1' });
    http.expectOne('/api/v1/peis/pei-1/mapa').flush({
      peiId: 'pei-1',
      versionId: 'v1',
      estado: 'publicado',
      ejes: [
        {
          id: 'e1',
          nombre: 'Conducción',
          descripcion: null,
          activo: true,
          revision: 1,
          objetivos: [
            objetivo('dig-01', true, [indicador('a', '100'), indicador('b', '80')]),
            objetivo('dig-02', false, [indicador('c', '50')]),
          ],
        },
        {
          id: 'e2',
          nombre: 'Atención',
          descripcion: null,
          activo: true,
          revision: 1,
          objetivos: [],
        },
        {
          id: 'e3',
          nombre: 'Retirado',
          descripcion: null,
          activo: false,
          revision: 1,
          objetivos: [],
        },
      ],
    });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const totales = [...el.querySelectorAll('.resumen strong')].map((n) => n.textContent?.trim());
    expect(totales).toEqual(['2', '1', '2']);
    const ejes = [...el.querySelectorAll('details.eje .eje-titulo strong')].map(
      (n) => n.textContent,
    );
    expect(ejes).toEqual(['Conducción', 'Atención']);
    expect(el.textContent).toContain('DIG-01');
    expect(el.textContent).not.toContain('DIG-02');
    expect([...el.querySelectorAll('td.meta')].map((n) => n.textContent?.trim())).toEqual([
      '100 %',
      '80 %',
    ]);
    http.verify();
  });
});

describe('POA dentro del PEI', () => {
  it('resume estado, versión, productos, actividades y avance sin montos', () => {
    const { fixture, http } = setup(PeiPoas, { peiId: 'pei-1' });
    http.expectOne('/api/v1/peis/pei-1/poas').flush([
      {
        id: 'poa-1',
        anio: 2026,
        estado: 'publicado',
        vigente: true,
        fechaInicio: '2026-01-01',
        fechaFin: '2026-12-31',
        evaluaciones: [],
      },
    ]);
    http.expectOne('/api/v1/poas/poa-1/programacion').flush({
      productos: [{}, {}],
      actividades: [
        {
          id: 'a1',
          nombre: 'A1',
          meses: ['1', '1', '1', null, null, null, null, null, null, null, null, null],
          regla: 'acumulativa',
          fin: '2026-12-31',
        },
      ],
      composiciones: [{ poaVersion: 1 }, { poaVersion: 2 }],
    });
    http.expectOne('/api/v1/poas/poa-1/ejecucion').flush({ avances: [] });
    fixture.detectChanges();
    const texto: string = fixture.nativeElement.textContent;
    expect(texto).toContain('Publicado');
    expect(texto).toContain('V2');
    expect(
      [...fixture.nativeElement.querySelectorAll('.cifras dd')]
        .slice(1, 3)
        .map((n: Element) => n.textContent?.trim()),
    ).toEqual(['2', '1']);
    expect(texto).not.toMatch(/presupuesto|RD\$|monto/i);
    expect(fixture.nativeElement.querySelector('a[href="/poas/poa-1"]')).not.toBeNull();
    http.verify();
  });
});
