import { TestBed } from '@angular/core/testing';
import { MemoriaVista } from './memoria-vista';
import { Session } from './session';

it('separa planes y elimina las vistas al cerrar sesión aunque se vuelva a la misma institución', () => {
  const session = TestBed.inject(Session);
  const inst = {id:'a', rol:'Auditor', nombre:'Instituto', dependenciaId:null, modulos:{pei:true, poa:true}};
  session.active.set(inst);
  const memoria = TestBed.inject(MemoriaVista);
  const anterior = memoria.abrir<string>('plan-a');
  anterior.guardar('T1');
  expect(memoria.abrir('plan-a').leer()).toBe('T1');
  expect(memoria.abrir('plan-b').leer()).toBeUndefined();
  session.expire();
  session.active.set({...inst, id:'b'});
  anterior.guardar('T2');
  expect(memoria.abrir('plan-a').leer()).toBeUndefined();
  session.active.set(inst);
  expect(memoria.abrir('plan-a').leer()).toBeUndefined();
});

it('al expirar elimina solo los borradores de la identidad actual', () => {
  const session = TestBed.inject(Session);
  vi.spyOn(session, 'draftScope').mockReturnValue(['emisor', 'ana', 'a']);
  const clave = (usuario: string) => JSON.stringify(['sisplan.actividad', 'emisor', usuario, 'a', '/plan']);
  sessionStorage.setItem(clave('ana'), '1');
  sessionStorage.setItem(clave('juan'), '2');
  session.expire();
  expect(sessionStorage.getItem(clave('ana'))).toBeNull();
  expect(sessionStorage.getItem(clave('juan'))).toBe('2');
  sessionStorage.removeItem(clave('juan'));
});
