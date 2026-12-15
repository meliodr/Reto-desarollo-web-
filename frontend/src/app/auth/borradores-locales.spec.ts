import { TestBed } from '@angular/core/testing';
import { BorradoresLocales } from './borradores-locales';
import { Session } from './session';

afterEach(() => sessionStorage.clear());
const validar = (v: unknown): v is { texto: string } => !!v && typeof v === 'object' && typeof (v as { texto?: unknown }).texto === 'string';

function preparar() {
  const sesion = TestBed.inject(Session);
  sesion.active.set({id: 'inst', nombre: 'Institución', rol: 'ResponsableArea', dependenciaId: 'area', modulos: {pei: false, poa: true}});
  const identidad = vi.spyOn(sesion, 'draftScope').mockReturnValue(['issuer', 'ana', 'inst']);
  return {sesion, identidad, drafts: TestBed.inject(BorradoresLocales)};
}

it('recupera la propuesta, su versión de base y el envío incierto sin confirmar ni enviar nada', () => {
  const {drafts} = preparar();
  const local = drafts.abrir<{texto: string}>('producto', '/poas/a');
  expect(local.guardar({texto: 'Pendiente'}, 'r1', true)).toBe(true);
  const recuperado = drafts.abrir<{texto: string}>('producto', '/poas/a');
  expect(recuperado.leer(validar)).toEqual({version: 1, valor: {texto: 'Pendiente'}, base: 'r1', incierto: true});
  expect(recuperado.mensaje()).toContain('sin confirmación');
  expect(recuperado.eliminar()).toBe(true);
  expect(local.leer(validar)).toBeNull();
});

it('separa identidad, recurso y rol y no deja que un manejador anterior borre otro ámbito', () => {
  const {drafts, identidad, sesion} = preparar();
  const anterior = drafts.abrir<{texto: string}>('descarte', '/poas/a/p1');
  anterior.guardar({texto: 'Solo Ana'});
  expect(drafts.abrir('descarte', '/poas/a/p2').leer(validar)).toBeNull();
  identidad.mockReturnValue(['issuer', 'bea', 'inst']);
  const otra = drafts.abrir<{texto: string}>('descarte', '/poas/a/p1');
  expect(otra.leer(validar)).toBeNull(); otra.guardar({texto: 'Solo Bea'});
  expect(anterior.eliminar()).toBe(false); expect(anterior.guardar({texto: 'No reemplazar'})).toBe(false);
  expect(otra.leer(validar)?.valor.texto).toBe('Solo Bea');
  sesion.active.update(a => a && {...a, rol: 'DirectorArea'});
  expect(otra.leer(validar)).toBeNull();
  expect(drafts.abrir('descarte', '/poas/a/p1').leer(validar)).toBeNull();
});

it('rechaza contenido local corrupto y explica el fallo de almacenamiento', () => {
  const {drafts} = preparar();
  const local = drafts.abrir<{texto: string}>('producto', '/poas/a');
  local.guardar({texto: 'Texto'});
  const key = sessionStorage.key(0)!;
  sessionStorage.setItem(key, '{incorrecto');
  expect(local.leer(validar)).toBeNull(); expect(local.mensaje()).toContain('No se pudo recuperar');
  const save = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('QuotaExceededError'); });
  expect(local.guardar({texto: 'Texto'})).toBe(false);
  expect(local.mensaje()).toContain('Mantén el formulario abierto');
  save.mockRestore();
});
