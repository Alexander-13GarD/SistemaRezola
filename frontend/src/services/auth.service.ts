import { api, getStoredToken, removeStoredToken, setStoredToken } from './api';
import { UsuarioSesion } from '../types/api';

export interface LoginResponse {
  success: boolean;
  mensaje: string;
  data: {
    token: string;
    usuario: UsuarioSesion;
  };
}

export const authService = {
  async login(nombre_usuario: string, password: string): Promise<UsuarioSesion> {
    const res = await api.post<LoginResponse>('/auth/login', {
      nombre_usuario,
      password
    }, { skipAuth: true });

    if (res.data?.token && res.data?.usuario) {
      setStoredToken(res.data.token);
      localStorage.setItem('rezola_usuario', JSON.stringify(res.data.usuario));
      return res.data.usuario;
    }

    throw new Error('Respuesta inválida del servidor de autenticación');
  },

  async getMe(): Promise<UsuarioSesion> {
    const res = await api.get<{ success: boolean; data: UsuarioSesion }>('/auth/me');
    if (res.data) {
      localStorage.setItem('rezola_usuario', JSON.stringify(res.data));
      return res.data;
    }
    throw new Error('No se pudo verificar la sesión');
  },

  logout(): void {
    removeStoredToken();
  },

  getStoredUser(): UsuarioSesion | null {
    const raw = localStorage.getItem('rezola_usuario');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  getToken(): string | null {
    return getStoredToken();
  }
};
