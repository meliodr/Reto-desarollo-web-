import { resumen } from './avance-tablero';

it('no suma unidades: distingue meta cero, avance pendiente, verificado y valor final', () => {
  const actividad = {
    id: 'a',
    nombre: 'Cobertura',
    meses: ['30', '50', null],
    regla: 'valor_final',
    fin: '2026-03-31',
  };
  const avance = {
    actividadId: 'a',
    periodo: '2026-02-01',
    valor: 45,
    registradaEn: '2026-02-28',
    evidencias: [{ estado: 'validada' }],
  };
  const r = resumen(
    [actividad, { ...actividad, id: 'b', meses: ['0'] }, { ...actividad, id: 'c' }, { ...actividad, id: 'd', regla: 'promedio', meses: ['20'] }],
    [
      avance,
      { ...avance, periodo: '2026-01-01', valor: 100 },
      { ...avance, actividadId: 'c', evidencias: [{ estado: 'presentada' }] },
    ],
    [],
    2026,
    1,
  );
  expect(r.valores).toEqual([90, 0]);
  expect(r.poa).toBe(50);
  expect(r.pei).toBeNull();
});
it('cuenta sólo mediciones validadas del trimestre y año elegidos', () => {
  const m = {
    fin: '2026-06-30',
    estado: 'validada',
    cumple: true,
    registradaEn: '2026-07-01',
    indicador: 'Indicador',
  };
  expect(
    resumen(
      [],
      [],
      [m, { ...m, cumple: false }, { ...m, estado: 'pendiente' }, { ...m, fin: '2025-06-30' }],
      2026,
      2,
    ).pei,
  ).toBe(50);
});
