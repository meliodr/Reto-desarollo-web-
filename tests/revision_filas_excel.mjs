import assert from 'node:assert/strict';
import {revisarFilasExcel} from '../frontend/src/app/poa/revision-filas-excel.ts';

const base = {meta: '1', meses: ['1', ...Array(11).fill(null)], regla: 'acumulativa'};
const filas = [
  {...base, filaExcel: 19, codigo: '8', actividad: ''},
  {...base, filaExcel: 20, codigo: ' 8 ', actividad: '  '},
];
const errores = revisarFilasExcel(filas);
assert.deepEqual(errores.filter(i => i.campo === 'actividad').map(i => i.fila), [19, 20]);
assert.deepEqual(errores.filter(i => i.campo === 'código').map(i => i.fila), [19, 20]);
assert.match(errores.find(i => i.campo === 'código').causa, /19, 20/);
filas[0].actividad = 'Primera actividad';
filas[1].actividad = 'Segunda actividad';
filas[1].codigo = '9';
assert.deepEqual(revisarFilasExcel(filas), []);
assert.equal(revisarFilasExcel([{...base, filaExcel: 3, codigo: ' ', actividad: 'Actividad'}])[0].campo, 'código');
const fila = {...base, filaExcel: 12, codigo: '1', actividad: 'Actividad'};
const campos = cambios => revisarFilasExcel([{...fila, ...cambios}]).map(i => i.campo);
assert.deepEqual(campos({meta: '0,3', meses: ['0.1', '0,2', ...Array(10).fill(null)]}), []);
assert.deepEqual(campos({meta: '0.2', meses: ['0.1', '0.2', ...Array(10).fill(null)], regla: 'valor_final'}), []);
assert.deepEqual(campos({meta: '0.2', meses: ['0.1', ...Array(11).fill(null)], regla: 'promedio'}), []);
assert.deepEqual(campos({meta: '0.2', meses: ['0.1', ...Array(11).fill(null)], regla: 'reduccion'}), []);
assert.ok(campos({meta: '0.2', meses: ['0.1', '0.2', ...Array(10).fill(null)]}).includes('programación'));
assert.ok(campos({meses: Array(12).fill(null)}).includes('meses'));
assert.deepEqual(campos({meta: '0', meses: ['0', ...Array(11).fill(null)]}), []);
assert.ok(campos({meses: ['incorrecto', ...Array(11).fill(null)]}).includes('meses'));
assert.ok(campos({regla: ''}).includes('regla'));
console.log('Revisión de filas: duplicados y actividades vacías detectados y corregidos.');
