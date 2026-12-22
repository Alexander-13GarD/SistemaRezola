import { api } from './api';
import { notificarCambioDatos } from '../hooks/useTiempoReal';
import {
  AforoAreaItem,
  CerrarMasivoResponse,
  ConfigHorarioVisitas,
  EntradaResponseData,
  ListaHistorialResponse,
  ListaPresentesResponse,
  RegistrarEntradaDTO,
  RegistrarSalidaDTO,
  RegularizarAccesoDTO,
  ReporteResumenResponse,
  SalidaResponseData
} from '../types/api';

function generarUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const accesoService = {
  async registrarEntrada(dto: RegistrarEntradaDTO): Promise<EntradaResponseData> {
    const payload: RegistrarEntradaDTO = {
      ...dto,
      clave_solicitud: dto.clave_solicitud || generarUuid()
    };
    const res = await api.post<{ success: boolean; mensaje: string; data: EntradaResponseData }>(
      '/accesos/entrada',
      payload
    );
    notificarCambioDatos();
    return res.data;
  },

  async registrarSalida(dto: RegistrarSalidaDTO): Promise<SalidaResponseData> {
    const payload: RegistrarSalidaDTO = {
      ...dto,
      clave_solicitud: dto.clave_solicitud || generarUuid()
    };
    const res = await api.post<{ success: boolean; mensaje: string; data: SalidaResponseData }>(
      '/accesos/salida',
      payload
    );
    notificarCambioDatos();
    return res.data;
  },

  async regularizarAcceso(idAcceso: number, dto: RegularizarAccesoDTO) {
    const payload: RegularizarAccesoDTO = {
      ...dto,
      clave_solicitud: dto.clave_solicitud || generarUuid()
    };
    const res = await api.post<{ success: boolean; mensaje: string; data: any }>(
      `/accesos/${idAcceso}/regularizaciones`,
      payload
    );
    notificarCambioDatos();
    return res.data;
  },

  async obtenerHorarioVisitas(): Promise<ConfigHorarioVisitas> {
    const res = await api.get<{ success: boolean; data: ConfigHorarioVisitas }>(
      '/accesos/horario-visitas'
    );
    return res.data;
  },

  async actualizarHorarioVisitas(dto: {
    hora_fin_visitas: string;
    cierre_automatico_activo: boolean;
  }): Promise<ConfigHorarioVisitas> {
    const res = await api.put<{ success: boolean; mensaje: string; data: ConfigHorarioVisitas }>(
      '/accesos/horario-visitas',
      dto
    );
    notificarCambioDatos();
    return res.data;
  },

  async cerrarVisitasMasivo(dto: {
    id_area?: number;
    motivo: string;
    sustento: string;
  }): Promise<CerrarMasivoResponse> {
    const res = await api.post<{ success: boolean; mensaje: string; data: CerrarMasivoResponse }>(
      '/accesos/cerrar-masivo',
      dto
    );
    notificarCambioDatos();
    return res.data;
  },

  async listarPresentes(filtros: {
    pagina?: number;
    limite?: number;
    busqueda?: string;
    id_area?: number;
    todos?: boolean;
  } = {}): Promise<ListaPresentesResponse> {
    const params = new URLSearchParams();
    if (filtros.pagina) params.append('pagina', filtros.pagina.toString());
    if (filtros.limite) params.append('limite', filtros.limite.toString());
    if (filtros.busqueda) params.append('busqueda', filtros.busqueda);
    if (filtros.id_area) params.append('id_area', filtros.id_area.toString());
    if (filtros.todos) params.append('todos', '1');

    const qs = params.toString();
    const endpoint = `/accesos/presentes${qs ? `?${qs}` : ''}`;
    const res = await api.get<{ success: boolean; data: ListaPresentesResponse }>(endpoint);
    return res.data;
  },

  async consultarAforo(): Promise<AforoAreaItem[]> {
    const res = await api.get<{ success: boolean; data: AforoAreaItem[] }>('/accesos/aforo');
    return res.data;
  },

  async listarHistorial(filtros: {
    pagina?: number;
    limite?: number;
    busqueda?: string;
    id_area?: number;
    estado?: 'TODOS' | 'DENTRO' | 'SALIO';
    fecha_inicio?: string;
    fecha_fin?: string;
  } = {}): Promise<ListaHistorialResponse> {
    const params = new URLSearchParams();
    if (filtros.pagina) params.append('pagina', filtros.pagina.toString());
    if (filtros.limite) params.append('limite', filtros.limite.toString());
    if (filtros.busqueda) params.append('busqueda', filtros.busqueda);
    if (filtros.id_area) params.append('id_area', filtros.id_area.toString());
    if (filtros.estado) params.append('estado', filtros.estado);
    if (filtros.fecha_inicio) params.append('fecha_inicio', filtros.fecha_inicio);
    if (filtros.fecha_fin) params.append('fecha_fin', filtros.fecha_fin);

    const qs = params.toString();
    const endpoint = `/accesos/historial${qs ? `?${qs}` : ''}`;
    const res = await api.get<{ success: boolean; data: ListaHistorialResponse }>(endpoint);
    return res.data;
  },

  async generarReportes(filtros: {
    fecha_inicio?: string;
    fecha_fin?: string;
    id_area?: number;
  } = {}): Promise<ReporteResumenResponse> {
    const params = new URLSearchParams();
    if (filtros.fecha_inicio) params.append('fecha_inicio', filtros.fecha_inicio);
    if (filtros.fecha_fin) params.append('fecha_fin', filtros.fecha_fin);
    if (filtros.id_area) params.append('id_area', filtros.id_area.toString());

    const qs = params.toString();
    const endpoint = `/accesos/reportes${qs ? `?${qs}` : ''}`;
    const res = await api.get<{ success: boolean; data: ReporteResumenResponse }>(endpoint);
    return res.data;
  }
};
