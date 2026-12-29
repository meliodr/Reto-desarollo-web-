import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Calendario } from './calendario';
import { Session } from './auth/session';

describe('calendario anual', () => {
  it('envía cuatro propuestas editables al endpoint anual', () => {
    TestBed.configureTestingModule({
      imports: [Calendario],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const session = TestBed.inject(Session);
    session.active.set({ id: 'i', nombre: 'Institución', rol: 'AdministradorInstitucional', dependenciaId: null, modulos: { pei: false, poa: false } });
    const fixture = TestBed.createComponent(Calendario);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/calendario').flush([]);
    http.match(r => r.url === '/api/v1/calendario/eventos').forEach(r => r.flush([]));
    const anual = fixture.nativeElement.querySelector('form[aria-labelledby="cal-anual-titulo"]') as HTMLFormElement;
    const ayuda = anual.querySelector('#cal-anual-horas')!;
    expect(ayuda.textContent).toContain('desplazamiento horario');
    expect(anual.querySelectorAll('fieldset input[required][aria-describedby="cal-anual-horas"]')).toHaveLength(12);
    const component = fixture.componentInstance;
    component.zona = 'America/Santo_Domingo';
    component.anio = 2027;
    component.prepararTrimestres();
    component.trimestres.forEach((q, i) => {
      q.limiteEntrega = `2027-${['03','06','09','12'][i]}-21T16:00:00-04:00`;
      q.inicioSolicitudes = `2027-${['03','06','09','12'][i]}-05T09:00:00-04:00`;
      q.limiteSolicitudes = `2027-${['03','06','09','12'][i]}-24T15:00:00-04:00`;
    });
    component.proponerAnual();
    const req = http.expectOne('/api/v1/calendario/anual');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.trimestres.map((q: { periodo: string }) => q.periodo)).toEqual([
      '2027-01-01', '2027-04-01', '2027-07-01', '2027-10-01',
    ]);
    req.flush({ anio: 2027, cantidad: 4 });
    fixture.detectChanges();
    http.match(r => r.url === '/api/v1/calendario').forEach(r => r.flush([]));
    http.match(r => r.url === '/api/v1/calendario/eventos').forEach(r => r.flush([]));
    http.verify();
  });
});
