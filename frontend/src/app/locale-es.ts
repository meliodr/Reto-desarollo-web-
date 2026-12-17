import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';

/**
 * Datos de idioma español para las fechas con nombre de mes. No se fija como LOCALE_ID
 * global para no cambiar el formato de los números que ya muestran otras pantallas.
 */
registerLocaleData(localeEs, 'es');
export const ES = 'es';
