/**
 * Utilidades para formateo de fechas y horas en zona horaria America/Lima (Perú, UTC-5)
 */

export const ZONA_HORARIA_PERU = 'America/Lima';

/**
 * Formatea una fecha/hora UTC a cadena legible de fecha en America/Lima
 * Ejemplo: "lunes, 12 de octubre de 2026"
 */
export function formatearFechaPeru(fechaUtc: string | Date | null | undefined): string {
  if (!fechaUtc) return '-';
  const d = typeof fechaUtc === 'string' ? new Date(fechaUtc) : fechaUtc;
  if (isNaN(d.getTime())) return '-';

  return d.toLocaleDateString('es-PE', {
    timeZone: ZONA_HORARIA_PERU,
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
}

/**
 * Formatea una fecha/hora UTC a cadena corta de fecha: "DD/MM/YYYY"
 */
export function formatearFechaCortaPeru(fechaUtc: string | Date | null | undefined): string {
  if (!fechaUtc) return '-';
  const d = typeof fechaUtc === 'string' ? new Date(fechaUtc) : fechaUtc;
  if (isNaN(d.getTime())) return '-';

  return d.toLocaleDateString('es-PE', {
    timeZone: ZONA_HORARIA_PERU,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

/**
 * Formatea una hora UTC a cadena legible en America/Lima: "HH:mm:ss" o "hh:mm a.m./p.m."
 */
export function formatearHoraPeru(fechaUtc: string | Date | null | undefined, incluirSegundos = false): string {
  if (!fechaUtc) return '-';
  const d = typeof fechaUtc === 'string' ? new Date(fechaUtc) : fechaUtc;
  if (isNaN(d.getTime())) return '-';

  return d.toLocaleTimeString('es-PE', {
    timeZone: ZONA_HORARIA_PERU,
    hour: '2-digit',
    minute: '2-digit',
    second: incluirSegundos ? '2-digit' : undefined,
    hour12: true
  });
}

/**
 * Formatea fecha y hora combinadas: "12/10/2026 03:45 p. m."
 */
export function formatearFechaHoraPeru(fechaUtc: string | Date | null | undefined): string {
  if (!fechaUtc) return '-';
  const d = typeof fechaUtc === 'string' ? new Date(fechaUtc) : fechaUtc;
  if (isNaN(d.getTime())) return '-';

  return `${formatearFechaCortaPeru(d)} ${formatearHoraPeru(d)}`;
}

/**
 * Calcula el texto legible de tiempo de permanencia a partir de los minutos
 */
export function formatearMinutosPermanencia(minutos: number | null | undefined): string {
  if (minutos === null || minutos === undefined || minutos < 0) return '-';
  if (minutos < 1) return 'Menos de 1 min';
  if (minutos < 60) return `${minutos} min`;
  
  const horas = Math.floor(minutos / 60);
  const minRestantes = minutos % 60;
  if (minRestantes === 0) return `${horas} h`;
  return `${horas} h ${minRestantes} min`;
}

/**
 * Calcula permanencia en minutos transcurridos desde una fecha UTC hasta ahora
 */
export function calcularMinutosDesdeUtc(fechaUtc: string | Date): number {
  const d = typeof fechaUtc === 'string' ? new Date(fechaUtc) : fechaUtc;
  if (isNaN(d.getTime())) return 0;
  const diffMs = Date.now() - d.getTime();
  return Math.max(0, Math.floor(diffMs / 60000));
}

/**
 * Obtiene la fecha actual (o de un Date dado) en formato YYYY-MM-DD
 * ajustada estrictamente a la zona horaria de Perú (America/Lima, UTC-5),
 * evitando que a partir de las 19:00 h salte al día siguiente por desfase UTC.
 */
export function obtenerFechaYmdPeru(d: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA_PERU,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);

  const y = partes.find((p) => p.type === 'year')?.value || '2026';
  const m = partes.find((p) => p.type === 'month')?.value || '01';
  const day = partes.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${day}`;
}

/**
 * Convierte una fecha YYYY-MM-DD al inicio del día en hora peruana (00:00:00.000 -05:00) en ISO UTC
 */
export function inicioDiaPeruIso(fechaYmd: string): string {
  return new Date(`${fechaYmd}T00:00:00.000-05:00`).toISOString();
}

/**
 * Convierte una fecha YYYY-MM-DD al final del día en hora peruana (23:59:59.999 -05:00) en ISO UTC
 */
export function finDiaPeruIso(fechaYmd: string): string {
  return new Date(`${fechaYmd}T23:59:59.999-05:00`).toISOString();
}

