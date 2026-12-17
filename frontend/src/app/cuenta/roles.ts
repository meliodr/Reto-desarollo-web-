/** Nombres legibles de los roles y lo que cada uno puede hacer en SISPLAN. */
export const rolEtiquetas: Record<string, string> = {
  SuperAdministrador: 'Superadministrador',
  AdministradorInstitucional: 'Administrador institucional',
  DirectorPlanificacion: 'Director de Planificación',
  AnalistaPlanificacion: 'Analista de Planificación',
  Planificador: 'Planificador',
  ResponsableArea: 'Responsable de área',
  DirectorArea: 'Director de área',
  Auditor: 'Auditor',
  MaximaAutoridad: 'Máxima Autoridad',
  ComiteEstrategico: 'Comité Estratégico',
  Involucrado: 'Involucrado',
};

export const rolDescripciones: Record<string, string[]> = {
  SuperAdministrador: [
    'Aprueba los calendarios trimestrales propuestos por cada institución.',
    'No consulta expedientes PEI ni POA.',
  ],
  AdministradorInstitucional: [
    'Propone el calendario trimestral de la institución.',
    'Consulta el historial de auditoría de la institución.',
    'No consulta expedientes PEI ni POA.',
  ],
  DirectorPlanificacion: [
    'Revisa y eleva los PEI y POA de la institución.',
    'Valida evidencias pendientes y aplica reprogramaciones aprobadas.',
  ],
  AnalistaPlanificacion: [
    'Formula PEI: ejes, objetivos, indicadores y riesgos.',
    'Formula POA, registra mediciones y remite solicitudes.',
  ],
  Planificador: [
    'Formula PEI: ejes, objetivos, indicadores y riesgos.',
    'Formula POA, registra mediciones y remite solicitudes.',
  ],
  ResponsableArea: [
    'Formula los productos y actividades del POA de su área.',
    'Registra avances y evidencias de sus actividades.',
  ],
  DirectorArea: [
    'Revisa la programación de su área.',
    'Da conformidad a los cambios de participación.',
  ],
  Auditor: ['Consulta planes, evidencias e historial de auditoría.', 'No modifica expedientes.'],
  MaximaAutoridad: ['Aprueba los planes y decide las solicitudes remitidas.'],
  ComiteEstrategico: ['Consulta y revisa los planes estratégicos.'],
  Involucrado: ['Registra el avance de las actividades que tiene asignadas.'],
};

export function rolEtiqueta(rol: string | undefined | null): string {
  return (rol && rolEtiquetas[rol]) || rol || '—';
}
