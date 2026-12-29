import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { activateAnalyst } from '../../testing/membresia';
import { Pei } from './pei-api';
import { PeiVersiones } from './pei-versiones';
import { PeiWorkflowApi } from './pei-workflow-api';

const pei: Pei = {
  id: 'pei-1', versionId: 'version-1', nombre: 'Plan', tipo: 'ordinario',
  fechaInicio: '2026-01-01', fechaFin: '2029-12-31', mision: '', vision: '', valores: '', estado: 'publicado',
};

it('muestra los valores antes y después del cambio estratégico real', () => {
  TestBed.configureTestingModule({
    imports: [PeiVersiones],
    providers: [provideRouter([]), { provide: PeiWorkflowApi, useValue: {
      versions: () => of([{ versionId: 'version-2', numero: 2, estado: 'borrador' }]),
      changes: () => of([{
        id: 'change-1', versionVigente: { id: 'version-1', numero: 1 },
        versionPropuesta: { id: 'version-2', numero: 2, estado: 'borrador' },
        ventana: '2026-Q2', ventanaAbierta: true, justificacion: 'Actualizar objetivo',
        elementos: 'Objetivo del eje', evidencia: { tipo: 'acta', referencia: 'ACTA-12' }, creadaEn: '2026-01-01',
        diferencias: [{ elemento: 'objetivo', clave: 'obj-1', nombre: 'Mejorar atención', cambio: 'modificado',
          detalle: { antes: 'Atender solicitudes en plazo', despues: 'Resolver el 90% en plazo' } }],
        efectosPoa: [], motivoRechazo: null,
      }]), history: () => of([]),
    } }],
  });
  activateAnalyst(true, false);
  const fixture = TestBed.createComponent(PeiVersiones);
  fixture.componentRef.setInput('pei', pei);
  fixture.componentRef.setInput('refreshKey', 'etag');
  fixture.detectChanges();
  fixture.componentInstance.open.set(true);
  fixture.detectChanges();
  const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
  expect(text).toContain('Atender solicitudes en plazo');
  expect(text).toContain('Resolver el 90% en plazo');
  expect((fixture.nativeElement as HTMLElement).querySelectorAll('.comparison-values > div')).toHaveLength(2);
});
