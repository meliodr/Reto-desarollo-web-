import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '../auth/session';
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
it('recupera solo las correcciones propias de esa carga y las retira al confirmar', async () => {
  sessionStorage.clear();
  TestBed.configureTestingModule({imports:[PeiExcel], providers:[provideHttpClient(), provideHttpClientTesting()]});
  const session = TestBed.inject(Session);
  session.active.set({id:'inst', nombre:'Institución', rol:'AnalistaPlanificacion', dependenciaId:null, modulos:{pei:true,poa:true}});
  const scope = vi.spyOn(session, 'draftScope').mockReturnValue(['realm','ana','inst']);
  const http = TestBed.inject(HttpTestingController);
  const url = '/api/v1/peis/plan/excel';
  async function abrir(id = 'carga', confirmada = false) {
    const f = TestBed.createComponent(PeiExcel);
    f.componentRef.setInput('peiId', 'plan');
    f.detectChanges();
    http.expectOne(url).flush({id, confirmada, revision:{
      objetivos:[{fila:6,eje:'',codigo:'1',nombre:'Objetivo',resultado:'Meta',indicador:'Tasa',linea:'Acción'}],
      incidencias:[{fila:6,campo:'eje',causa:'Falta eje'}],
    }});
    f.detectChanges(); await f.whenStable();
    return f;
  }
  const primera = await abrir();
  const eje = primera.nativeElement.querySelector('fieldset input');
  eje.value = 'Nuevo eje'; eje.dispatchEvent(new Event('input', {bubbles:true}));
  primera.nativeElement.querySelector('button').click();
  http.expectOne(url + '/carga/confirmar').error(new ProgressEvent('error'));
  primera.destroy();
  scope.mockReturnValue(['realm','bea','inst']);
  const otra = await abrir();
  expect(otra.componentInstance.items[0].eje).toBe(''); otra.destroy();
  scope.mockReturnValue(['realm','ana','inst']);
  const distinta = await abrir('otra');
  expect(distinta.componentInstance.items[0].eje).toBe(''); distinta.destroy();
  const recuperada = await abrir();
  expect(recuperada.nativeElement.querySelector('fieldset input').value).toBe('Nuevo eje');
  http.expectNone(req => req.method === 'POST');
  recuperada.nativeElement.querySelector('button').click();
  const req = http.expectOne(url + '/carga/confirmar');
  expect(req.request.body.objetivos[0].eje).toBe('Nuevo eje');
  req.flush({ejes:1,objetivos:1,indicadores:1}); recuperada.detectChanges();
  expect(recuperada.nativeElement.textContent).toContain('Matriz incorporada');
  expect(recuperada.nativeElement.textContent).not.toContain('1 incidencias');
  expect(sessionStorage.length).toBe(0); recuperada.destroy();
  const final = await abrir('carga', true);
  expect(final.nativeElement.textContent).not.toContain('incidencias');
  http.verify();
});
