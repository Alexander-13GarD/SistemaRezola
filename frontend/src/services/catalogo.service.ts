import { api } from './api';
import { CatalogosActivos, HospitalizacionItem, TurnoItem } from '../types/api';

export const catalogoService = {
  async obtenerCatalogos(): Promise<CatalogosActivos> {
    const res = await api.get<{ success: boolean; data: CatalogosActivos }>('/catalogos');
    return res.data;
  },

  async obtenerHospitalizaciones(opciones?: {
    id_area?: number;
    todos?: boolean;
  }): Promise<HospitalizacionItem[]> {
    const params = new URLSearchParams();
    if (opciones?.id_area) params.append('id_area', String(opciones.id_area));
    if (opciones?.todos) params.append('todos', '1');
    const qs = params.toString();
    const res = await api.get<{ success: boolean; data: HospitalizacionItem[] }>(
      `/catalogos/hospitalizaciones${qs ? `?${qs}` : ''}`
    );
    return res.data;
  },

  async sugerirPacientesPorVinculo(idVisitante: number): Promise<HospitalizacionItem[]> {
    const res = await api.get<{ success: boolean; data: HospitalizacionItem[] }>(
      `/catalogos/pacientes-sugeridos/${idVisitante}`
    );
    return res.data;
  },

  async buscarPacientesPorNombre(nombre: string): Promise<HospitalizacionItem[]> {
    const res = await api.get<{ success: boolean; data: HospitalizacionItem[] }>(
      `/catalogos/pacientes/buscar?nombre=${encodeURIComponent(nombre)}`
    );
    return res.data;
  },

  async listarTurnos(): Promise<TurnoItem[]> {
    const res = await api.get<{ success: boolean; data: TurnoItem[] }>('/catalogos/turnos');
    return res.data;
  },

  async asignarTurno(dto: {
    id_usuario: number;
    id_area: number;
    inicio_utc?: string;
    fin_utc?: string;
    reemplazar_existente?: boolean;
  }) {
    const res = await api.post<{ success: boolean; mensaje: string; data: any }>('/catalogos/turnos', dto);
    return res.data;
  },

  async cerrarTurno(idTurno: number, motivo: string) {
    const res = await api.post<{ success: boolean; mensaje: string; data: any }>(
      `/catalogos/turnos/${idTurno}/cerrar`,
      { motivo }
    );
    return res.data;
  },

  async guardarVinculoFamiliar(dto: {
    id_visitante: number;
    id_paciente: number;
    parentesco: string;
    sustento: string;
    activo?: boolean;
  }) {
    const res = await api.post<{ success: boolean; mensaje: string; data: any }>(
      '/catalogos/vinculos-familiares',
      dto
    );
    return res.data;
  }
};
