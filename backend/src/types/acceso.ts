export type MetodoAcceso = 'LECTORA' | 'CAMARA' | 'MANUAL';

export interface RegistrarEntradaDTO {
  id_persona: number;
  id_area?: number | null;
  id_motivo?: number | null;
  id_punto?: number | null;
  metodo: MetodoAcceso;
  id_hospitalizacion: number;
  clave_solicitud?: string | null;
}

export interface EntradaResponse {
  id_acceso: number;
  entrada_utc: string; // ISO 8601 UTC
  id_hospitalizacion?: number;
  id_area?: number;
}

export interface RegistrarSalidaDTO {
  id_persona: number;
  id_punto?: number | null;
  clave_solicitud?: string | null;
}

export interface SalidaResponse {
  id_acceso: number;
  entrada_utc: string; // ISO 8601 UTC
  salida_utc: string;  // ISO 8601 UTC
  salida_hora_conocida?: boolean;
  segundos?: number;
  minutos_aproximados: number;
}

export interface RegularizarAccesoDTO {
  tipo: 'CERRAR_SALIDA_OMITIDA' | 'ANULAR_ENTRADA';
  motivo: string;
  sustento: string;
  fecha_declarada_utc?: string | null;
  clave_solicitud?: string | null;
}
