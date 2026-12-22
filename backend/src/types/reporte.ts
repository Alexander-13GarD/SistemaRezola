export interface PresenteItem {
  id_acceso: number;
  id_persona: number;
  tipo_documento: string;
  numero_documento: string;
  nombres: string;
  apellidos: string;
  id_area: number;
  area: string;
  motivo: string;
  punto_entrada: string | null;
  metodo_entrada: string;
  entrada_utc: string;
  minutos_dentro: number;
  segundos_dentro?: number;
  id_hospitalizacion?: number | null;
  paciente_visitado?: string | null;
}

export interface FiltroPresentesDTO {
  id_area?: number;
  busqueda?: string;
  todos?: boolean;
  pagina?: number;
  limite?: number;
}

export interface ListaPresentesResponse {
  total: number;
  pagina: number;
  limite: number;
  total_paginas: number;
  instante_consulta_utc?: string;
  data: PresenteItem[];
}

export interface AforoAreaItem {
  id_area: number;
  area: string;
  pacientes_internados: number;
  visitantes_dentro: number;
  limite_visitantes: number | null;
  porcentaje_ocupacion: number | null;
  estado_aforo: 'DISPONIBLE' | 'ALERTA' | 'COMPLETO' | 'SIN_LIMITE';
}

export interface ReporteFiltroDTO {
  fecha_inicio: string; // ISO 8601 o YYYY-MM-DD
  fecha_fin: string;    // ISO 8601 o YYYY-MM-DD
  id_area?: number;
}

export interface IngresosPorHoraItem {
  fecha_utc: string;
  hora_utc: number;
  ingresos: number;
}

export interface EstadisticaAreaItem {
  id_area: number;
  area: string;
  ingresos: number;
  promedio_minutos: number | null;
  promedio_segundos?: number | null;
}

export interface ReporteResumenResponse {
  periodo: {
    inicio_utc: string;
    fin_utc: string;
  };
  totales: {
    total_ingresos: number;
    total_salidas_registradas: number;
    accesos_actualmente_abiertos: number;
  };
  ingresos_por_hora: IngresosPorHoraItem[];
  estadisticas_por_area: EstadisticaAreaItem[];
}

export interface HistorialItem {
  id_acceso: number;
  id_persona: number;
  tipo_documento: string;
  numero_documento: string;
  nombres: string;
  apellidos: string;
  id_area: number;
  area: string;
  motivo: string;
  punto_entrada: string | null;
  punto_salida: string | null;
  metodo_entrada: string;
  entrada_utc: string;
  salida_utc: string | null;
  minutos_permanencia: number | null;
  segundos_permanencia?: number | null;
  salida_hora_conocida?: boolean;
  anulado?: boolean;
  estado: 'DENTRO' | 'SALIO' | 'ANULADO';
  id_hospitalizacion?: number | null;
  paciente_visitado?: string | null;
  operador_entrada?: string | null;
  operador_salida?: string | null;
}

export interface FiltroHistorialDTO {
  pagina?: number;
  limite?: number;
  busqueda?: string;
  id_area?: number;
  estado?: 'TODOS' | 'DENTRO' | 'SALIO';
  fecha_inicio?: string;
  fecha_fin?: string;
}

export interface ListaHistorialResponse {
  total: number;
  pagina: number;
  limite: number;
  total_paginas: number;
  data: HistorialItem[];
}
