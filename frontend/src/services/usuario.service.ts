import { api } from './api';
import { CrearUsuarioDTO, UsuarioItem } from '../types/api';

export const usuarioService = {
  async listarUsuarios(): Promise<UsuarioItem[]> {
    const res = await api.get<{ success: boolean; data: UsuarioItem[] }>('/usuarios');
    return res.data;
  },

  async crearUsuario(dto: CrearUsuarioDTO): Promise<UsuarioItem> {
    const res = await api.post<{ success: boolean; mensaje: string; data: UsuarioItem }>('/usuarios', dto);
    return res.data;
  },

  async cambiarEstadoUsuario(idUsuario: number, activo: boolean): Promise<UsuarioItem> {
    const res = await api.patch<{ success: boolean; mensaje: string; data: UsuarioItem }>(
      `/usuarios/${idUsuario}/estado`,
      { activo }
    );
    return res.data;
  }
};
