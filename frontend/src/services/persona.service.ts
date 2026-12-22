import { api, ApiError } from './api';
import { Persona, PersonaBusquedaResponse, TipoDocumento } from '../types/api';

export const personaService = {
  async buscarPorDocumento(tipo: TipoDocumento, numero: string): Promise<PersonaBusquedaResponse> {
    try {
      const res = await api.get<PersonaBusquedaResponse>(`/personas/${tipo}/${encodeURIComponent(numero)}`);
      return res;
    } catch (err: any) {
      if (err instanceof ApiError && err.statusCode === 404) {
        return {
          success: false,
          encontrado: false,
          mensaje: err.message
        };
      }
      throw err;
    }
  },

  async crearPersona(datos: {
    tipo_documento: TipoDocumento;
    numero_documento: string;
    nombres: string;
    apellidos: string;
  }): Promise<Persona> {
    const res = await api.post<{ success: boolean; mensaje: string; data: Persona }>('/personas', datos);
    return res.data;
  },

  async actualizarPersona(
    id: number,
    datos: { nombres: string; apellidos: string }
  ): Promise<Persona> {
    const res = await api.put<{ success: boolean; mensaje: string; data: Persona }>(`/personas/${id}`, datos);
    return res.data;
  }
};
