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
