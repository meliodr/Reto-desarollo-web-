export const poaStateLabels: Record<string, string> = {
  borrador: 'Borrador',
  formulacion: 'En formulación',
  en_revision: 'En revisión de área',
  observado: 'Observado',
  aprobado_area: 'Aprobado por el área',
  consolidado: 'Consolidado',
  aprobado: 'Aprobado',
  publicado: 'Publicado',
  rechazado: 'Rechazado',
  en_ejecucion: 'En ejecución',
  cerrado: 'Cerrado',
};

export function tieneSeguimientoPoa(estado: string) {
  return estado === 'publicado' || estado === 'en_ejecucion' || estado === 'cerrado';
}
