export interface TurnoActivoInfo {
  id_turno: number;
  id_area: number;
  nombre_area: string;
  inicio_utc: string;
  fin_utc: string;
}

export interface JwtPayload {
  id_usuario: number;
  nombre_usuario: string;
  nombres: string;
  apellidos: string;
  rol: string;
  turno_activo?: TurnoActivoInfo | null;
}

// Extender la interfaz Request de Express para incluir el usuario autenticado
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}
