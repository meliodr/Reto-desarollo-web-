import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router, Routes } from '@angular/router';
import { Session } from './auth/session';
import { InstitutionHome } from './institution-home';

export interface PendingChanges {
  canLeave(): boolean;
}

const pendingChangesGuard: CanDeactivateFn<PendingChanges> = (component) =>
  component?.canLeave() ?? true;
const allow =
  (check: (session: Session) => boolean): CanActivateFn =>
  () => {
    const session = inject(Session);
    return check(session) || inject(Router).parseUrl(session.home());
  };

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'institucion' },
  { path: 'institucion', title: 'Institución · SISPLAN', component: InstitutionHome },
  {
    path: 'seguimiento',
    title: 'Seguimiento · SISPLAN',
    canActivate: [allow((s) => s.pei() || s.poa())],
    loadComponent: () => import('./cuenta/seguimiento').then((m) => m.Seguimiento),
  },
  {
    path: 'avisos',
    title: 'Avisos y tareas · SISPLAN',
    canActivate: [allow((s) => s.canRead())],
    loadComponent: () => import('./cuenta/avisos').then((m) => m.Avisos),
  },
  {
    path: 'perfil',
    title: 'Mi perfil · SISPLAN',
    canActivate: [allow((s) => s.active() !== null)],
    loadComponent: () => import('./cuenta/perfil').then((m) => m.Perfil),
  },
  {
    path: 'accesos',
    title: 'Accesos institucionales · SISPLAN',
    canActivate: [
      allow((session) =>
        ['AdministradorInstitucional', 'SuperAdministrador'].includes(session.active()?.rol ?? ''),
      ),
    ],
    loadComponent: () => import('./cuenta/accesos').then((m) => m.Accesos),
  },
  {
    path: 'gestion-institucional',
    title: 'Gestión institucional · SISPLAN',
    canActivate: [
      allow((s) =>
        [
          'SuperAdministrador',
          'AdministradorInstitucional',
          'DirectorPlanificacion',
          'Auditor',
        ].includes(s.active()?.rol ?? ''),
      ),
    ],
    loadComponent: () =>
      import('./cuenta/gestion-institucional').then((m) => m.GestionInstitucional),
  },
  {
    path: 'configuracion',
    title: 'Configuración · SISPLAN',
    canActivate: [allow((s) => s.active() !== null)],
    loadComponent: () => import('./cuenta/configuracion').then((m) => m.Configuracion),
  },
  {
    path: 'calendario',
    title: 'Calendario institucional · SISPLAN',
    canActivate: [allow((s) => s.canRead())],
    loadComponent: () => import('./calendario').then((m) => m.Calendario),
  },
  {
    path: 'ventanas-formulacion',
    canDeactivate: [pendingChangesGuard],
    title: 'Ventanas de formulación · SISPLAN',
    canActivate: [
      allow((s) =>
        ['AnalistaPlanificacion', 'DirectorPlanificacion', 'AdministradorInstitucional'].includes(
          s.active()?.rol ?? '',
        ),
      ),
    ],
    loadComponent: () => import('./ventanas-formulacion').then((m) => m.VentanasFormulacionPage),
  },
  {
    path: 'peis',
    canActivate: [allow((session) => session.pei())],
    title: 'Planes estratégicos · SISPLAN',
    loadComponent: () => import('./pei/pei-list').then((m) => m.PeiList),
  },
  {
    path: 'peis/nuevo',
    canActivate: [allow((session) => session.canPlan())],
    title: 'Nuevo PEI · SISPLAN',
    loadComponent: () => import('./pei/pei-form').then((m) => m.PeiForm),
    canDeactivate: [pendingChangesGuard],
  },
  {
    path: 'peis/:id/versiones/:versionId/seguimiento',
    canActivate: [allow((session) => session.pei())],
    title: 'Seguimiento del PEI · SISPLAN',
    loadComponent: () => import('./pei/pei-seguimiento').then((m) => m.PeiSeguimiento),
    canDeactivate: [pendingChangesGuard],
  },
  {
    path: 'peis/:id/versiones/:versionId/evaluacion-final',
    canActivate: [allow((s) => s.pei())],
    title: 'Evaluación final del PEI · SISPLAN',
    loadComponent: () => import('./pei/pei-evaluacion-final').then((m) => m.PeiEvaluacionFinal),
  },
  {
    path: 'peis/:id/versiones/:versionId',
    canActivate: [allow((session) => session.pei())],
    title: 'Versión del PEI · SISPLAN',
    loadComponent: () => import('./pei/pei-version-page').then((m) => m.PeiVersionPage),
  },
  {
    path: 'peis/:id',
    canActivate: [allow((session) => session.pei())],
    title: 'Plan estratégico · SISPLAN',
    loadComponent: () => import('./pei/pei-form').then((m) => m.PeiForm),
    canDeactivate: [pendingChangesGuard],
  },
  {
    path: 'poas',
    canActivate: [allow((session) => session.poa())],
    title: 'Planes operativos · SISPLAN',
    loadComponent: () => import('./poa/poa-list').then((m) => m.PoaList),
    canDeactivate: [pendingChangesGuard],
  },
  {
    path: 'poas/informe',
    canActivate: [allow((s) => s.poa())],
    title: 'Informe del POA · SISPLAN',
    loadComponent: () => import('./poa/poa-informe').then((m) => m.PoaInforme),
  },
  {
    path: 'poas/pendientes-de-cierre',
    canActivate: [allow((s) => s.poa() && s.active()?.rol === 'DirectorPlanificacion')],
    title: 'Evidencias pendientes · SISPLAN',
    loadComponent: () => import('./poa/poa-pendientes').then((m) => m.PoaPendientes),
  },
  {
    path: 'poas/conformidades',
    canActivate: [allow((s) => s.poa() && s.active()?.rol === 'DirectorArea')],
    title: 'Conformidad de participación · SISPLAN',
    loadComponent: () =>
      import('./poa/conformidades-participacion').then((m) => m.ConformidadesParticipacion),
  },
  {
    path: 'poas/:id/continuidad',
    canActivate: [allow((s) => s.poa() && s.canFormulatePoa())],
    title: 'Continuidad entre años · SISPLAN',
    loadComponent: () => import('./poa/poa-continuidad').then((m) => m.PoaContinuidad),
  },
  {
    path: 'poas/:id/ejecucion',
    canDeactivate: [pendingChangesGuard],
    canActivate: [allow((session) => session.poa())],
    title: 'Ejecución del POA · SISPLAN',
    loadComponent: () => import('./poa/poa-ejecucion').then((m) => m.PoaEjecucion),
  },
  {
    path: 'poas/:id/incorporaciones',
    canDeactivate: [pendingChangesGuard],
    canActivate: [allow((s) => s.poa())],
    title: 'Incorporaciones del POA · SISPLAN',
    loadComponent: () => import('./poa/poa-incorporaciones').then((m) => m.PoaIncorporaciones),
  },
  {
    path: 'poas/:id',
    canActivate: [allow((session) => session.poa())],
    title: 'Programación del POA · SISPLAN',
    loadComponent: () => import('./poa/poa-programacion').then((m) => m.PoaProgramacion),
    canDeactivate: [pendingChangesGuard],
  },
  {
    path: 'auditoria',
    canActivate: [allow((session) => session.canAudit())],
    title: 'Historial de auditoría · SISPLAN',
    loadComponent: () => import('./auth/auditoria').then((m) => m.Auditoria),
  },
  {
    path: '**',
    title: 'Página no encontrada · SISPLAN',
    loadComponent: () => import('./pei/not-found').then((m) => m.NotFound),
  },
];
