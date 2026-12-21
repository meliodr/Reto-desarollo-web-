export interface Actividad {
  id: string;
  nombre: string;
  meses: (string | null)[];
  regla: string;
  fin: string;
}
export interface Avance {
  actividadId: string;
  periodo: string;
  valor: number;
  registradaEn: string;
  evidencias: { estado: string }[];
}
export interface Medicion {
  fin: string;
  estado: string;
  cumple: boolean | null;
  registradaEn: string;
  indicador: string;
}

// Comparar proporciones, nunca sumar cantidades de unidades distintas.
export function resumen(
  actividades: Actividad[],
  avances: Avance[],
  mediciones: Medicion[],
  year: number,
  q: number,
) {
  const inicio = (q - 1) * 3;
  const mes = (fecha: string) => Number(fecha.slice(5, 7)) - 1;
  const dentro = (fecha: string) =>
    Number(fecha.slice(0, 4)) === year && mes(fecha) >= inicio && mes(fecha) < inicio + 3;
  const validadas = mediciones.filter(
    (m) => dentro(m.fin) && m.estado === 'validada' && m.cumple !== null,
  );
  const verificados = avances.filter(
    (a) =>
      dentro(a.periodo) &&
      a.evidencias.length &&
      a.evidencias.every((e) => e.estado === 'validada'),
  );
  const valores: number[] = [];
  for (const a of actividades) {
    const meses = a.meses
      .slice(inicio, inicio + 3)
      .flatMap((v, i) => (v == null ? [] : [{ meta: Number(v), mes: inicio + i }]));
    if (a.regla !== 'acumulativa' && a.regla !== 'valor_final') continue;
    const seleccion = a.regla === 'valor_final' ? meses.slice(-1) : meses;
    const meta = seleccion.reduce((t, m) => t + m.meta, 0);
    if (meta <= 0) continue;
    const cantidad = verificados
      .filter((v) => v.actividadId === a.id && seleccion.some((m) => m.mes === mes(v.periodo)))
      .reduce((t, v) => t + v.valor, 0);
    valores.push((cantidad * 100) / meta);
  }
  return {
    q,
    valores,
    poa: valores.length
      ? Math.round((100 * valores.filter((v) => v >= 90).length) / valores.length)
      : null,
    pei: validadas.length
      ? Math.round((100 * validadas.filter((m) => m.cumple).length) / validadas.length)
      : null,
    total: validadas.length,
  };
}
