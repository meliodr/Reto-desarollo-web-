import { activateAnalyst } from '../../testing/membresia';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Pei } from './pei-api';
import { PeiForm } from './pei-form';

const pei: Pei = {
  id: 'pei-1',
  versionId: 'version-1',
  nombre: 'Plan institucional',
  tipo: 'ordinario',
  fechaInicio: '2026-01-01',
  fechaFin: '2029-12-31',
  mision: 'Servir a la comunidad.',
  vision: 'Una institución accesible.',
  valores: 'Transparencia y responsabilidad.',
  estado: 'borrador',
};
const workflowUrl = '/api/v1/pei-versiones/version-1/transiciones';

describe('Flujo del PEI en Angular', () => {
  let fixture: ComponentFixture<PeiForm>;
  let http: HttpTestingController;
  let view: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PeiForm],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ id: pei.id })) },
        },
      ],
    });
    activateAnalyst();
    fixture = TestBed.createComponent(PeiForm);
    http = TestBed.inject(HttpTestingController);
    view = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    // La vista de estructura y las cifras de cada POA son consultas de lectura propias de la página.
    for (const req of http.match('/api/v1/peis/pei-1/mapa')) {
      if (!req.cancelled)
        req.flush({ peiId: pei.id, versionId: pei.versionId, estado: pei.estado, ejes: [] });
    }
    for (const req of http.match((r) =>
      /^\/api\/v1\/poas\/[^/]+\/(programacion|ejecucion)$/.test(r.url),
    )) {
      if (!req.cancelled) req.flush(null, { status: 404, statusText: 'Not Found' });
    }
    http.verify();
  });

  function openPlan(
    estado: Pei['estado'],
    acciones: string[],
    indicadoresDigemapsPendientes?: number,
  ) {
    http
      .expectOne('/api/v1/peis/pei-1')
      .flush({ ...pei, estado }, { headers: { ETag: '"rev-1"' } });
    fixture.detectChanges();
    if (estado === 'borrador') http.expectOne('/api/v1/peis/pei-1/excel').flush(null);
    http.expectOne('/api/v1/peis/pei-1/ejes').flush([]);
    http
      .expectOne({ method: 'GET', url: workflowUrl })
      .flush({ acciones, indicadoresDigemapsPendientes });
    fixture.detectChanges();
  }

  function button(label: string) {
    return [...view.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  }

  function click(label: string) {
    const item = button(label);
    if (!item) throw new Error(`No se encontró el botón ${label}`);
    item.click();
    fixture.detectChanges();
  }

  it('confirma la retirada, permite cancelarla y vuelve a editar solo tras respuesta satisfactoria', () => {
    openPlan('en_revision', ['retirar']);
    click('Retirar solicitud');
    expect(view.textContent).toContain('Se conservarán los datos y el historial');
    expect(view.textContent).not.toContain('Confirma la publicación');
    http.expectNone({method:'POST',url:workflowUrl});
    click('Cancelar');
    http.expectNone({method:'POST',url:workflowUrl});
    expect(view.querySelector<HTMLInputElement>('#nombre')?.disabled).toBe(true);
    click('Retirar solicitud'); click('Confirmar retirada');
    const retiro=http.expectOne({method:'POST',url:workflowUrl});
    expect(retiro.request.body.accion).toBe('retirar');
    expect(retiro.request.headers.get('If-Match')).toBe('"rev-1"');
    retiro.flush({...pei,estado:'borrador'},{headers:{ETag:'"rev-2"'}});
    fixture.detectChanges();
    http.expectOne({method:'GET',url:workflowUrl}).flush({acciones:['enviar']});
    http.match('/api/v1/peis/pei-1/excel').forEach(r=>{if(!r.cancelled)r.flush(null);});
    fixture.detectChanges();
    expect(view.textContent).toContain('Solicitud retirada. El PEI vuelve a borrador.');
    expect(view.querySelector<HTMLInputElement>('#nombre')?.disabled).toBe(false);
    expect(button('Enviar a revisión')).toBeDefined();
  });

  it('un rechazo de revisión al retirar conserva el PEI y exige actualizar antes de repetir', () => {
    openPlan('en_revision',['retirar']);
    click('Retirar solicitud'); click('Confirmar retirada');
    http.expectOne({method:'POST',url:workflowUrl}).flush({title:'Revisión anterior'},{status:412,statusText:'Precondition Failed'});
    fixture.detectChanges();
    expect(view.textContent).not.toContain('Solicitud retirada.');
    expect(view.querySelector<HTMLInputElement>('#nombre')?.disabled).toBe(true);
    expect(button('Actualizar PEI')).toBeDefined();
    expect(button('Confirmar retirada')).toBeUndefined();
    http.expectNone({method:'POST',url:workflowUrl});
  });

  it('protege los cambios locales y vuelve el plan de solo lectura al enviarlo', () => {
    openPlan('borrador', ['enviar']);
    const name = view.querySelector<HTMLInputElement>('#nombre')!;
    name.value = 'Edición sin guardar';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Enviar a revisión')?.disabled).toBe(true);
    http.expectNone({ method: 'POST', url: workflowUrl });
    fixture.componentInstance.form.markAsPristine();
    fixture.detectChanges();
    click('Enviar a revisión');
    const submit = http.expectOne({ method: 'POST', url: workflowUrl });
    expect(submit.request.headers.get('If-Match')).toBe('"rev-1"');
    expect(submit.request.body.accion).toBe('enviar');
    submit.flush({ ...pei, estado: 'en_revision' }, { headers: { ETag: '"rev-2"' } });
    fixture.detectChanges();
    http.expectOne({ method: 'GET', url: workflowUrl }).flush({ acciones: ['devolver'] });
    fixture.detectChanges();
    expect(name.disabled).toBe(true);
    expect(button('Agregar eje')).toBeUndefined();
    expect(button('Aprobar PEI')).toBeUndefined();
    expect(view.textContent).toContain('En revisión');
  });

  it('carga la estructura de una nueva revisión al reemplazar la versión mostrada', () => {
    openPlan('borrador', ['enviar']);
    const form = fixture.componentInstance;
    form.fetchLatest();
    http
      .expectOne('/api/v1/peis/pei-1')
      .flush(
        { ...pei, versionId: 'version-2', versionOrigenId: pei.versionId },
        { headers: { ETag: '"rev-2"' } },
      );
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      form.replaceWithLatest();
      fixture.detectChanges();
      http.expectOne('/api/v1/peis/pei-1/ejes').flush([]);
      http.expectOne('/api/v1/pei-versiones/version-2/transiciones').flush({ acciones: [] });
    } finally {
      confirm.mockRestore();
    }
  });

  it.each([
    [0, '0 indicadores DIGEMAPS pendientes de configuración'],
    [1, '1 indicador DIGEMAPS pendiente de configuración'],
    [4, '4 indicadores DIGEMAPS pendientes de configuración'],
  ])('muestra %d indicadores pendientes antes de confirmar la publicación', (cantidad, texto) => {
    openPlan('aprobado', ['publicar'], cantidad);
    expect(view.textContent).not.toContain(texto);
    click('Publicar PEI');
    expect(view.textContent).toContain(texto);
    expect(button('Confirmar publicación')?.disabled).toBe(false);
    http.expectNone({ method: 'POST', url: workflowUrl });
    click('Cancelar');
    expect(view.textContent).not.toContain(texto);
  });

  it('pide confirmar la publicación y muestra los POA y sus cuatrimestres', () => {
    openPlan('aprobado', ['publicar']);
    click('Publicar PEI');
    http.expectNone({ method: 'POST', url: workflowUrl });
    click('Confirmar publicación');
    const publication = http.expectOne({ method: 'POST', url: workflowUrl });
    expect(publication.request.body.accion).toBe('publicar');
    publication.flush({ ...pei, estado: 'publicado' }, { headers: { ETag: '"rev-2"' } });
    fixture.detectChanges();
    http.expectOne('/api/v1/peis/pei-1/poas').flush([
      {
        id: 'poa-1',
        anio: 2026,
        estado: 'formulacion',
        vigente: true,
        fechaInicio: '2026-01-01',
        fechaFin: '2026-12-31',
        evaluaciones: [
          {
            id: 'cut-1',
            cuatrimestre: 1,
            estado: 'generada',
            fechaInicio: '2026-01-01',
            fechaFin: '2026-04-30',
          },
          {
            id: 'cut-2',
            cuatrimestre: 2,
            estado: 'generada',
            fechaInicio: '2026-05-01',
            fechaFin: '2026-08-31',
          },
          {
            id: 'cut-3',
            cuatrimestre: 3,
            estado: 'generada',
            fechaInicio: '2026-09-01',
            fechaFin: '2026-12-31',
          },
        ],
      },
    ]);
    fixture.detectChanges();
    expect(view.textContent).toContain('POA 2026');
    expect(view.textContent).toContain('En formulación');
    expect(view.querySelectorAll('.poa-detail li')).toHaveLength(3);
    expect(view.textContent).toContain('Cuatrimestre 3');
  });

  it('consulta la versión oficial y el motivo de devolución en modo solo PEI', () => {
    activateAnalyst(true, false);
    http
      .expectOne('/api/v1/peis/pei-1')
      .flush({ ...pei, estado: 'publicado' }, { headers: { ETag: '"rev-9"' } });
    fixture.detectChanges();
    http.expectOne('/api/v1/peis/pei-1/ejes').flush([]);
    http.expectNone('/api/v1/peis/pei-1/poas');
    expect(view.querySelector('h1')?.textContent).toContain('PEI oficial');
    click('Ver versiones e historial');
    http
      .expectOne('/api/v1/peis/pei-1/versiones')
      .flush([{ versionId: 'version-1', numero: 1, revision: 9, estado: 'publicado' }]);
    http.expectOne('/api/v1/peis/pei-1/cambios').flush([]);
    http.expectOne('/api/v1/pei-versiones/version-1/historial').flush([
      {
        revision: 3,
        accion: 'devolver',
        estadoAnterior: 'en_revision',
        estadoNuevo: 'observado',
        motivo: 'Revisar el resultado esperado.',
        registradaEn: '2026-11-26T12:00:00Z',
        emisor: 'http://127.0.0.1:8080/realms/sisplan',
        sujeto: 'director-plan',
      },
    ]);
    fixture.detectChanges();
    expect(view.querySelector('a[href="/peis/pei-1/versiones/version-1"]')?.textContent).toContain(
      'Versión 1 · Publicado',
    );
    expect(view.textContent).toContain('Revisar el resultado esperado.');
    expect(view.textContent).toContain('director-plan');
  });

  it('RF-015: abre un cambio estratégico justificado de la versión oficial y protege su vigencia', () => {
    activateAnalyst(true, false);
    http
      .expectOne('/api/v1/peis/pei-1')
      .flush({ ...pei, estado: 'publicado' }, { headers: { ETag: '"rev-9"' } });
    fixture.detectChanges();
    http.expectOne('/api/v1/peis/pei-1/ejes').flush([]);
    click('Ver versiones e historial');
    http.expectOne('/api/v1/peis/pei-1/versiones').flush([]);
    http.expectOne('/api/v1/peis/pei-1/cambios').flush([]);
    http.expectOne('/api/v1/pei-versiones/version-1/historial').flush([]);
    fixture.detectChanges();
    click('Solicitar cambio estratégico');
    expect(button('Confirmar cambio estratégico')?.disabled).toBe(true);
    const windows = [
      ...view.querySelectorAll<HTMLOptionElement>('#pei-revision-window option'),
    ].map((o) => o.value);
    expect(windows.length).toBe(16);
    expect([windows[0], windows[15]]).toEqual(['2026-01-01', '2029-10-01']);
    const write = (selector: string, value: string, event = 'input') => {
      const field = view.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        selector,
      )!;
      field.value = value;
      field.dispatchEvent(new Event(event));
      fixture.detectChanges();
      return field;
    };
    const reason = write('#pei-revision-reason', 'Actualizar los indicadores del servicio.');
    expect(button('Confirmar cambio estratégico')?.disabled).toBe(true);
    write('#pei-revision-window', '2026-04-01', 'change');
    write('#pei-revision-elements', 'Indicadores del eje de atención.');
    write('#pei-revision-evidence-type', 'url', 'change');
    write('#pei-revision-evidence', 'https://intranet/acta-12');
    expect(button('Confirmar cambio estratégico')?.disabled).toBe(false);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      expect(fixture.componentInstance.canLeave()).toBe(false);
      expect(confirm).toHaveBeenCalledOnce();
      expect(reason.value).toBe('Actualizar los indicadores del servicio.');
    } finally {
      confirm.mockRestore();
    }
    click('Confirmar cambio estratégico');
    const draft = {
      ...pei,
      versionId: 'version-2',
      versionOrigenId: 'version-1',
    };
    const create = http.expectOne({ method: 'POST', url: '/api/v1/peis/pei-1/versiones' });
    expect(create.request.headers.get('If-Match')).toBe('"rev-9"');
    expect(create.request.body).toEqual({
      motivo: 'Actualizar los indicadores del servicio.',
      ventana: '2026-04-01',
      elementos: 'Indicadores del eje de atención.',
      evidencia: { tipo: 'url', referencia: 'https://intranet/acta-12' },
    });
    create.flush(draft, { status: 201, statusText: 'Created', headers: { ETag: '"rev-1"' } });
    fixture.detectChanges();
    http.expectOne('/api/v1/peis/pei-1').flush(draft, { headers: { ETag: '"rev-1"' } });
    fixture.detectChanges();
    http.expectOne('/api/v1/peis/pei-1/ejes').flush([]);
    http.expectOne('/api/v1/pei-versiones/version-2/transiciones').flush({ acciones: ['enviar'] });
    http.expectOne('/api/v1/peis/pei-1/excel').flush(null);
    const form = fixture.componentInstance.form.controls;
    expect(form.nombre.enabled).toBe(true);
    expect(form.fechaInicio.disabled).toBe(true);
    expect(form.fechaFin.disabled).toBe(true);
    expect(form.tipo.disabled).toBe(true);
  });

  it('RF-015: la Máxima Autoridad rechaza el cambio estratégico solo con motivo', () => {
    openPlan('en_revision', ['aprobar', 'devolver', 'rechazar']);
    click('Rechazar cambio estratégico');
    expect(view.querySelector('label[for=pei-return-reason]')?.textContent).toBe(
      'Motivo del rechazo',
    );
    expect(button('Rechazar cambio estratégico')?.disabled).toBe(true);
    const reason = view.querySelector<HTMLTextAreaElement>('#pei-return-reason')!;
    reason.value = 'La reorganización no está aprobada.';
    reason.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    click('Rechazar cambio estratégico');
    const submit = http.expectOne({ method: 'POST', url: workflowUrl });
    expect(submit.request.body).toEqual({
      accion: 'rechazar',
      motivo: 'La reorganización no está aprobada.',
    });
    submit.flush({ ...pei, estado: 'rechazado' }, { headers: { ETag: '"rev-3"' } });
    fixture.detectChanges();
    expect(view.textContent).toContain(
      'Cambio estratégico rechazado. Sigue vigente la versión oficial anterior.',
    );
  });
});
