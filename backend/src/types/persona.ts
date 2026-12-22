export type TipoDocumento = 'DNI' | 'CE' | 'PAS';

export interface Persona {
  id_persona: number;
  tipo_documento: TipoDocumento;
  numero_documento: string;
  nombres: string;
  apellidos: string;
  version?: string;
}

export interface CrearPersonaDTO {
  tipo_documento: TipoDocumento;
  numero_documento: string;
  nombres: string;
  apellidos: string;
}

export interface ActualizarPersonaDTO {
  nombres: string;
  apellidos: string;
  motivo?: string;
  version?: string;
}
