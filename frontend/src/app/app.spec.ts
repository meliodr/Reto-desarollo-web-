import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { activateAnalyst } from '../testing/membresia';
import { App } from './app';

@Component({ template: '<h1>Planes operativos anuales</h1>' })
class PoaPage {}

it('el enlace de salto enfoca el contenido y conserva la ruta del módulo', async () => {
  TestBed.configureTestingModule({
    imports: [App],
    providers: [provideRouter([{ path: 'poas', component: PoaPage }])],
  });
  activateAnalyst();
  const fixture = TestBed.createComponent(App);
  const router = TestBed.inject(Router);
  await router.navigateByUrl('/poas?origen=menu');
  fixture.detectChanges();
  const skip: HTMLAnchorElement = fixture.nativeElement.querySelector('.skip-link');
  const main: HTMLElement = fixture.nativeElement.querySelector('#main-content');
  const page = main.querySelector('h1');
  expect(page).toBeInstanceOf(HTMLElement);
  expect(page?.textContent).toBe('Planes operativos anuales');
  skip.focus();
  const activation = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 });
  skip.dispatchEvent(activation);
  expect(activation.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(main);
  expect(router.url).toBe('/poas?origen=menu');
  expect(main.querySelector('h1')).toBe(page);
});

it('cierra la navegación móvil con Escape y devuelve el foco al control', () => {
  TestBed.configureTestingModule({ imports: [App], providers: [provideRouter([])] });
  activateAnalyst();
  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  const menu: HTMLButtonElement = fixture.nativeElement.querySelector('.menu-movil');
  const nav: HTMLElement = fixture.nativeElement.querySelector('#navegacion-principal');
  // El DOM de pruebas no aplica la media query móvil.
  menu.style.display = 'flex';
  menu.click();
  fixture.detectChanges();
  expect(menu.getAttribute('aria-expanded')).toBe('true');
  const first = nav.querySelector('a')!;
  first.focus();
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  fixture.detectChanges();
  expect(menu.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(menu);
});
