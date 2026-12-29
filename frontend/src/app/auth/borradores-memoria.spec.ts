import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from '../app';
import { BorradorRecuperado, BorradoresMemoria, FormularioConservado, conservarBorrador } from './borradores-memoria';
import { Session } from './session';

const inst = { id: 'a', nombre: 'Centro', rol: 'Auditor', dependenciaId: null, modulos: { pei: true, poa: true } };

@Component({ selector: 'app-ficha', imports: [BorradorRecuperado], template: `
  <sisplan-borrador-recuperado [de]="borrador" (descartar)="texto = ''; borrador.limpiar()" />{{ texto }}` })
class Ficha {
  texto = '';
  enviando = false;
  readonly borrador = conservarBorrador({
    nombre: () => 'ficha', leer: () => this.texto, restaurar: previo => { this.texto = previo; }, enCurso: () => this.enviando,
  });
  constructor() { this.borrador.recuperar(); }
}

@Component({ imports: [FormularioConservado, BorradorRecuperado], template: `
  <form conservar="nativo" #copia="conservado" (submit)="$event.preventDefault()">
    <sisplan-borrador-recuperado [de]="copia" (descartar)="copia.descartar()" />
    @if (opciones().length) { <select name="actividad"><option value="">Elegir</option>
      @for (o of opciones(); track o) { <option [value]="o">{{ o }}</option> }</select> }
    <textarea name="resultado"></textarea><input type="file" name="archivo" /><input type="hidden" name="accion" value="vincular" />
  </form>` })
class Nativo { readonly opciones = input<string[]>([]); }

const abrir = () => { const f = TestBed.createComponent(Ficha); f.detectChanges(); return f; };

it('recupera el texto en la misma institución y rol, y lo borra al descartar', () => {
  const session = TestBed.inject(Session), borradores = TestBed.inject(BorradoresMemoria);
  session.active.set(inst);
  const primera = abrir();
  expect(borradores.hay()).toBe(false);
  primera.componentInstance.texto = 'Pendiente';
  expect(borradores.hay()).toBe(true);
  primera.destroy();
  expect(borradores.hay()).toBe(true);

  session.active.set({ ...inst, rol: 'DirectorArea' });
  const otroRol = abrir();
  expect(otroRol.componentInstance.texto).toBe('');
  otroRol.destroy();

  session.active.set({ ...inst });
  const vuelta = abrir();
  expect(vuelta.componentInstance.texto).toBe('Pendiente');
  expect(vuelta.nativeElement.textContent).toContain('Aún no se ha enviado');
  vuelta.nativeElement.querySelector('button').click();
  vuelta.detectChanges();
  expect(vuelta.nativeElement.textContent.trim()).toBe('');
  vuelta.destroy();
  expect(borradores.hay()).toBe(false);
  expect(abrir().componentInstance.texto).toBe('');
});

it('advierte si se salió durante el envío y no deja nada en el almacenamiento del navegador', () => {
  TestBed.inject(Session).active.set(inst);
  const almacenado = [localStorage.length, sessionStorage.length];
  const primera = abrir();
  primera.componentInstance.texto = 'En camino';
  primera.componentInstance.enviando = true;
  primera.destroy();
  expect([localStorage.length, sessionStorage.length]).toEqual(almacenado);
  expect(abrir().nativeElement.textContent).toContain('sin confirmar');
});

it('no conserva ni restaura nada tras cerrar sesión, aunque la vista siga abierta', () => {
  const session = TestBed.inject(Session), borradores = TestBed.inject(BorradoresMemoria);
  session.active.set(inst);
  const guardada = abrir();
  guardada.componentInstance.texto = 'De otra persona';
  guardada.destroy();
  const abierta = abrir();
  session.expire();
  session.active.set(inst);
  abierta.componentInstance.texto = 'Tardío';
  abierta.destroy();
  expect(borradores.hay()).toBe(false);
  expect(abrir().componentInstance.texto).toBe('');
});

it('restaura un formulario nativo cuando llegan sus opciones, sin archivos ni campos ocultos', () => {
  TestBed.inject(Session).active.set(inst);
  const montar = (opciones: string[]) => {
    const f = TestBed.createComponent(Nativo);
    f.componentRef.setInput('opciones', opciones);
    f.detectChanges();
    return { f, campo: (nombre: string) => f.nativeElement.querySelector(`[name=${nombre}]`) as HTMLInputElement };
  };
  const primera = montar(['a1', 'a2']);
  for (const [nombre, valor] of [['actividad', 'a2'], ['resultado', 'Taller hecho']]) {
    primera.campo(nombre).value = valor;
    primera.campo(nombre).dispatchEvent(new Event(nombre === 'actividad' ? 'change' : 'input', { bubbles: true }));
  }
  primera.f.destroy();

  const vuelta = montar([]);
  expect(vuelta.campo('resultado').value).toBe('Taller hecho');
  expect(vuelta.campo('accion').value).toBe('vincular');
  vuelta.f.componentRef.setInput('opciones', ['a1', 'a2']);
  vuelta.f.detectChanges();
  expect(vuelta.campo('actividad').value).toBe('a2');
  vuelta.f.nativeElement.querySelector('button').click();
  vuelta.f.detectChanges();
  expect(vuelta.campo('resultado').value).toBe('');
  vuelta.f.destroy();
  expect(TestBed.inject(BorradoresMemoria).hay()).toBe(false);
});

it('pide confirmación antes de cerrar la sesión, cambiar de institución o cerrar la pestaña con textos sin enviar', async () => {
  TestBed.configureTestingModule({ imports: [App], providers: [provideRouter([])] });
  const session = TestBed.inject(Session);
  session.active.set(inst);
  const app = TestBed.createComponent(App).componentInstance;
  const cerrar = vi.spyOn(session, 'logout').mockResolvedValue();
  const cambiar = vi.spyOn(session, 'selectInstitution').mockResolvedValue();
  const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const alCerrar = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  try {
    expect(alCerrar()).toBe(false);
    const ficha = abrir();
    ficha.componentInstance.texto = 'Pendiente';
    ficha.destroy();
    expect(alCerrar()).toBe(true);
    await app.logout();
    expect(cerrar).not.toHaveBeenCalled();
    const selector = document.createElement('select');
    selector.innerHTML = '<option value="a"></option><option value="b"></option>';
    selector.value = 'b';
    await app.switchInstitution(selector);
    expect(selector.value).toBe('a');
    expect(cambiar).not.toHaveBeenCalled();
    confirmar.mockReturnValue(true);
    await app.logout();
    expect(cerrar).toHaveBeenCalledOnce();
    expect(confirmar).toHaveBeenCalledTimes(3);
  } finally { confirmar.mockRestore(); }
});
