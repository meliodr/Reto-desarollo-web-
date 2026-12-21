export interface FilaParaRevision {
  filaExcel: number;
  codigo: string;
  actividad: string;
  meta: string;
  meses: (string | null)[];
  regla: string;
}

// La API admite hasta cuatro decimales; enteros escalados evitan errores binarios.
function cantidad(valor: string): bigint | null {
  const texto = valor.trim().replace(',', '.');
  if (!/^[0-9]{1,12}(\.[0-9]{1,4})?$/.test(texto) || texto.length > 17) return null;
  const [entero, decimal = ''] = texto.split('.');
  return BigInt(entero) * 10000n + BigInt(decimal.padEnd(4, '0'));
}

export interface IncidenciaFila {
  fila: number;
  campo: string;
  causa: string;
}

// Comprobación orientativa: la API valida todos los campos al confirmar.
export function revisarFilasExcel(filas: FilaParaRevision[]): IncidenciaFila[] {
  const incidencias: IncidenciaFila[] = [];
  const codigos = new Map<string, number[]>();
  for (const fila of filas) {
    const codigo = fila.codigo.trim();
    if (!codigo || codigo.length > 40) {
      incidencias.push({fila: fila.filaExcel, campo: 'código', causa: 'Indica una numeración de hasta 40 caracteres.'});
    } else {
      const clave = codigo.toUpperCase();
      codigos.set(clave, [...(codigos.get(clave) ?? []), fila.filaExcel]);
    }
    if (!fila.actividad.trim()) {
      incidencias.push({fila: fila.filaExcel, campo: 'actividad', causa: 'Especifica la actividad.'});
    }
    const meta = cantidad(fila.meta);
    if (meta === null) incidencias.push({fila: fila.filaExcel, campo: 'meta anual', causa: 'Indica una cantidad válida.'});
    const meses = fila.meses.map(valor => valor?.trim() ? cantidad(valor) : undefined);
    if (meses.length !== 12 || meses.some(valor => valor === null)) {
      incidencias.push({fila: fila.filaExcel, campo: 'meses', causa: 'Revisa las cantidades mensuales; deja vacío lo no programado.'});
    } else if (!['acumulativa', 'valor_final', 'reduccion', 'maximo', 'promedio'].includes(fila.regla)) {
      incidencias.push({fila: fila.filaExcel, campo: 'regla', causa: 'Selecciona cómo se calcula la meta anual.'});
    } else {
      const programados = meses.filter((valor): valor is bigint => valor !== undefined && valor !== null);
      if (!programados.length) {
        incidencias.push({fila: fila.filaExcel, campo: 'meses', causa: 'Indica al menos un mes programado.'});
      } else if (meta !== null && (fila.regla === 'acumulativa' || fila.regla === 'valor_final')) {
        const total = fila.regla === 'acumulativa' ? programados.reduce((a, b) => a + b, 0n) : programados[programados.length - 1];
        if (total !== meta) incidencias.push({fila: fila.filaExcel, campo: 'programación', causa: 'La meta anual no coincide con los meses según la regla elegida.'});
      }
    }
  }
  for (const filasDuplicadas of codigos.values()) {
    if (filasDuplicadas.length > 1) {
      for (const fila of filasDuplicadas) incidencias.push({fila, campo: 'código', causa: `Numeración repetida en filas ${filasDuplicadas.join(', ')}.`});
    }
  }
  return incidencias;
}
