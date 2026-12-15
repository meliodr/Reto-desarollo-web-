import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap, provideRouter} from '@angular/router';
import {BehaviorSubject} from 'rxjs';
import {Session} from '../auth/session';
import {PoaProgramacion} from './poa-programacion';

it('conserva solo versiones técnicas vigentes y limpia la selección al cambiar de POA', () => {
  const params = new BehaviorSubject(convertToParamMap({id: 'a'}));
  TestBed.configureTestingModule({
    imports: [PoaProgramacion],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      {provide: ActivatedRoute, useValue: {paramMap: params, snapshot: {paramMap: params.value}}}],
  }).overrideComponent(PoaProgramacion, {set: {template: ''}});
  TestBed.inject(Session).active.set({id: 'institucion', nombre: 'Institución', rol: 'DirectorPlanificacion', dependenciaId: null, modulos: {pei: false, poa: true}});
  const fixture = TestBed.createComponent(PoaProgramacion);
  const http = TestBed.inject(HttpTestingController);
  const component = fixture.componentInstance;
  const cargar = (id: string, productos: object[]) => {
    http.expectOne(`/api/v1/poas/${id}/programacion`).flush({
      plan: {anio: 2026, estado: 'borrador', revision: 1, inicio: '2026-01-01', fin: '2026-12-31', dependenciaId: null},
      productos, actividades: [], responsables: [], composiciones: [], historial: [], participaciones: [], involucrados: [], unidades: [], cambiosParticipacion: [], participantesVigentes: [],
    }, {headers: {ETag: '"r1"'}});
    http.expectOne('/api/v1/organizacion').flush({unidadesMedida: [], dependencias: []});
    http.expectOne(`/api/v1/poas/${id}/modificaciones`).flush([]);
    http.expectOne(`/api/v1/poas/${id}/descartes`).flush([]);
  };
  const tecnico = (id: string, versionId: string) => ({id, nombre: id, estado: 'aprobado_tecnico', versionId});
  fixture.detectChanges();
  cargar('a', [tecnico('aprobado', 'v1'), {id: 'borrador', estado: 'borrador', versionId: null}]);
  component.seleccion.add('v1');
  component.seleccion.add('version-ya-no-vigente');
  component.reload(); fixture.detectChanges();
  cargar('a', [tecnico('aprobado', 'v1'), {id: 'borrador', estado: 'borrador', versionId: null}]);
  expect([...component.seleccion]).toEqual(['v1']);
  component.transition('enviar');
  const envio = http.expectOne('/api/v1/poas/a/transiciones');
  expect(envio.request.body.versiones).toEqual(['v1']);
  envio.flush({title: 'No se pudo enviar'}, {status: 409, statusText: 'Conflict'});
  params.next(convertToParamMap({id: 'b'})); fixture.detectChanges();
  cargar('b', [tecnico('otro', 'v1')]);
  expect(component.seleccion.size).toBe(0);
  http.verify();
});
