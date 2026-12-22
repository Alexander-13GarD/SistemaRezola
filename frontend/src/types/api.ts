export type RolUsuario = 'ADMINISTRADOR' | 'VIGILANTE' | 'ESTADISTICA';

export type TipoDocumento = 'DNI' | 'CE' | 'PAS';

export type MetodoCaptura = 'LECTORA' | 'CAMARA' | 'MANUAL';

export interface TurnoActivoInfo {
  id_turno: number;
  id_area: number;
  nombre_area: string;
  inicio_utc: string;
  fin_utc: string;
}

export interface UsuarioSesion {
  id_usuario: number;
  nombre_usuario: string;
  nombres: string;
  apellidos: string;
  rol: RolUsuario;
  turno_activo?: TurnoActivoInfo | null;
}

export interface Persona {
  id_persona: number;
  tipo_documento: TipoDocumento;
  numero_documento: string;
  nombres: string;
  apellidos: string;
}

export interface PuntoAcceso {
  id_punto: number;
  nombre: string;
  activo: boolean;
}

export interface AreaServicio {
  id_area: number;
  nombre: string;
  limite_visitantes: number | null;
  activo: boolean;
}

export interface MotivoIngreso {
  id_motivo: number;
  codigo: string;
  descripcion: string;
  requiere_hospitalizacion: boolean;
  activo: boolean;
}

export interface CatalogosActivos {
  puntosAcceso: PuntoAcceso[];
  areasServicio: AreaServicio[];
  motivosIngreso: MotivoIngreso[];
}

export interface HospitalizacionItem {
  id_hospitalizacion: number;
  numero_historia: string;
  id_persona_paciente: number;
  paciente_tipo_doc: TipoDocumento;
  paciente_doc: string;
  paciente_nombres: string;
  paciente_apellidos: string;
  id_area: number;
  area_nombre: string;
  sala: string;
  cama_numero: string;
  cupo_maximo: number | null;
  visitantes_actuales: number;
  parentesco?: string;
}

export interface TurnoItem {
  id_turno: number;
  id_usuario: number;
  nombre_usuario: string;
  nombres: string;
  apellidos: string;
  id_area: number;
  nombre_area: string;
  inicio_utc: string;
  fin_utc: string;
  cerrado: boolean;
  motivo_cierre?: string | null;
  vigente_ahora: boolean;
}

export interface RegistrarEntradaDTO {
  id_persona: number;
  id_area?: number | null;
  id_motivo?: number | null;
  id_punto?: number | null;
  metodo: MetodoCaptura;
  id_hospitalizacion: number;
  clave_solicitud?: string | null;
}

export interface RegistrarSalidaDTO {
  id_persona: number;
  id_punto?: number | null;
  clave_solicitud?: string | null;
}

export interface RegularizarAccesoDTO {
  tipo: 'CERRAR_SALIDA_OMITIDA' | 'ANULAR_ENTRADA';
  motivo: string;
  sustento: string;
  fecha_declarada_utc?: string | null;
  clave_solicitud?: string | null;
}

export interface EntradaResponseData {
  id_acceso: number;
  entrada_utc: string;
  id_hospitalizacion?: number;
  id_area?: number;
}

export interface SalidaResponseData {
  id_acceso: number;
  entrada_utc: string;
  salida_utc: string;
  salida_hora_conocida?: boolean;
  segundos?: number;
  minutos_aproximados: number;
}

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
  pacientes_internados?: number;
  visitantes_dentro: number;
  limite_visitantes: number | null;
  porcentaje_ocupacion: number | null;
  estado_aforo: 'DISPONIBLE' | 'ALERTA' | 'COMPLETO' | 'SIN_LIMITE';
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

export interface ListaHistorialResponse {
  total: number;
  pagina: number;
  limite: number;
  total_paginas: number;
  data: HistorialItem[];
}

export interface UsuarioItem {
  id_usuario: number;
  nombre_usuario: string;
  nombres: string;
  apellidos: string;
  activo: boolean;
  id_rol: number;
  rol: RolUsuario;
}

export interface CrearUsuarioDTO {
  codigo_rol: RolUsuario;
  nombre_usuario: string;
  password: string;
  nombres: string;
  apellidos: string;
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
  ingresos_por_hora: Array<{
    fecha_utc: string;
    hora_utc: number;
    ingresos: number;
  }>;
  estadisticas_por_area: Array<{
    id_area: number;
    area: string;
    ingresos: number;
    promedio_minutos: number | null;
    promedio_segundos?: number | null;
  }>;
}

export interface PersonaBusquedaResponse {
  success: boolean;
  encontrado: boolean;
  data?: Persona;
  tieneAccesoAbierto?: boolean;
  idAccesoActivo?: number | null;
  mensaje?: string;
}

export interface ConfigHorarioVisitas {
  hora_fin_visitas: string;
  cierre_automatico_activo: boolean;
  hora_peru_actual: string;
  fuera_de_horario: boolean;
  ultima_ejecucion_automatica?: string | null;
}

export interface CerrarMasivoResponse {
  cerradas: number;
  errores: number;
}
