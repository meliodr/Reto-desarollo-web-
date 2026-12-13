import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '../auth/session';
import { PoaReprogramaciones } from './poa-reprogramaciones';

it('muestra la desviación original incluso después de aplicar el traslado', () => {
  TestBed.configureTestingModule({ imports:[PoaReprogramaciones], providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Session,useValue:{active:()=>({rol:'Auditor'})}}] });
  const fixture=TestBed.createComponent(PoaReprogramaciones), http=TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('planUrl','/plan');fixture.detectChanges();
  const panel:HTMLDetailsElement=fixture.nativeElement.querySelector('details');panel.open=true;panel.dispatchEvent(new Event('toggle'));
  http.expectOne('/plan/reprogramaciones').flush([{id:'solicitud',estado:'aplicada',original:2.45,reconocido:2,reservado:0,origen:'2313-03-01',destino:'2313-06-01',cantidad:0.45,decisiones:[]}]);
  fixture.detectChanges();expect(panel.textContent).toMatch(/Desviación original \(reconocido menos programado\): [-−]0[.,]45\b/);http.verify();
});
