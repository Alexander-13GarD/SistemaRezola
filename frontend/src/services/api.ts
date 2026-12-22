import { Capacitor, CapacitorHttp } from '@capacitor/core';

const SERVER_URL_STORAGE_KEY = 'rezola_server_url';

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return window.location.protocol === 'capacitor:' || window.location.protocol === 'file:';
  }
}

/**
 * Normaliza una dirección ingresada (ej. "192.168.0.104", "http://192.168.0.104:3000",
 * "https://mi-tunel.trycloudflare.com") a un origen listo para concatenar "/api".
 */
export function normalizeServerOrigin(raw: string): string {
  let clean = raw.trim();
  if (!clean) return '';

  clean = clean.replace(/\/api\/?$/i, '').replace(/\/+$/, '');

  if (!/^https?:\/\//i.test(clean)) {
    const esIpSinPuerto = /^\d{1,3}(\.\d{1,3}){3}$/.test(clean);
    clean = esIpSinPuerto ? `http://${clean}:3000` : `http://${clean}`;
  }

  return clean;
}

export function getStoredServerOrigin(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(SERVER_URL_STORAGE_KEY) || '';
}

export function setStoredServerOrigin(raw: string): string {
  const normalized = normalizeServerOrigin(raw);
  if (!normalized) {
    localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    return '';
  }
  localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
  return normalized;
}

export function getDefaultBuildOrigin(): string {
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return normalizeServerOrigin(envUrl);
  }
  return '';
}

export interface InfoRedServidor {
  ip: string | null;
  interfaz: string | null;
  tipo: string;
  ssid: string | null;
  red: string;
  subred: string | null;
  gateway: string | null;
  ips: Array<{
    ip: string;
    interfaz: string;
    tipo: string;
    gateway: string | null;
  }>;
  puertoBackend: number;
  puertoFrontend: number;
  backendUrl: string;
  frontendUrl: string;
  localhostBackendUrl: string;
  localhostFrontendUrl: string;
  actualizadoEn: string;
}

export async function obtenerInfoRedServidor(): Promise<InfoRedServidor | null> {
  try {
    const baseUrl = resolveBaseUrl();
    const url = `${baseUrl}/network`;

    if (isNativeApp()) {
      const resp = await CapacitorHttp.get({
        url,
        connectTimeout: 2500,
        readTimeout: 2500,
      });
      if (resp.status < 200 || resp.status >= 300) return null;
      return typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

function getNativeLocalIpv4(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const bridge = (window as any).RezolaNetwork;
    if (bridge && typeof bridge.getLocalIpv4 === 'function') {
      const ip = String(bridge.getLocalIpv4() || '').trim();
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !ip.startsWith('127.')) {
        return ip;
      }
    }
  } catch {
    // Puente nativo no disponible
  }
  return null;
}

export function resolveBaseUrl(): string {
  const storedOrigin = getStoredServerOrigin();
  if (storedOrigin) {
    return `${storedOrigin}/api`;
  }

  const buildOrigin = getDefaultBuildOrigin();

  // En APK nativa Android (Capacitor), usar la IP/URL embebida al compilar o la detectada en red local
  if (isNativeApp()) {
    if (buildOrigin) {
      return `${buildOrigin}/api`;
    }
    const nativeIp = getNativeLocalIpv4();
    if (nativeIp) {
      const subred = nativeIp.split('.').slice(0, 3).join('.');
      return `http://${subred}.1:3000/api`;
    }
    return 'http://192.168.1.1:3000/api';
  }

  // En navegador web (PC localhost:5173, IP LAN http://x.x.x.x:5173 o túnel HTTPS), usar el proxy '/api' de Vite
  if (typeof window !== 'undefined') {
    const envUrl = import.meta.env.VITE_API_URL;
    if (
      !envUrl ||
      envUrl.startsWith('/') ||
      envUrl.includes('localhost') ||
      envUrl.includes('127.0.0.1') ||
      envUrl.includes('192.168.') ||
      envUrl.includes('10.') ||
      envUrl.includes('172.')
    ) {
      return '/api';
    }
    return envUrl.replace(/\/+$/, '');
  }

  return buildOrigin ? `${buildOrigin}/api` : 'http://localhost:3000/api';
}

/**
 * Comprueba /health usando timeout nativo de CapacitorHttp en Android (evita fuga de hilos en ExecutorService)
 * o AbortController en navegador web.
 */
async function verificarHealthEnOrigen(origin: string, timeoutMs = 800): Promise<boolean> {
  const healthUrl = `${origin}/health`;
  try {
    if (isNativeApp()) {
      const resp = await CapacitorHttp.get({
        url: healthUrl,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      if (resp.status < 200 || resp.status >= 300) return false;
      const data = typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data;
      return Boolean(data && data.status === 'ok' && (data.app === 'rezola-backend' || data.database));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const resp = await fetch(healthUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return false;
    const data = await resp.json().catch(() => null);
    return Boolean(data && data.status === 'ok' && (data.app === 'rezola-backend' || data.database));
  } catch {
    return false;
  }
}

let descubrimientoEnCurso: Promise<string | null> | null = null;

/**
 * Detecta automáticamente el servidor Backend de Rezola en la red Wi-Fi local (puerto 3000)
 * usando timeouts nativos reales de Android y concurrencia estrictamente acotada (máx. 6 hilos)
 * para ser instantáneo y 100% estable sin saturar la memoria del celular.
 */
export async function autoDetectarServidorLocal(): Promise<string | null> {
  if (!isNativeApp()) return null;
  if (descubrimientoEnCurso) return descubrimientoEnCurso;

  descubrimientoEnCurso = (async () => {
    // 1. Probar primero candidatos conocidos (guardado, embebido al compilar, emulador)
    const candidatosRapidos = Array.from(
      new Set(
        [
          getStoredServerOrigin(),
          getDefaultBuildOrigin(),
          'http://10.0.2.2:3000',
        ].filter(Boolean)
      )
    );

    for (const origen of candidatosRapidos) {
      if (await verificarHealthEnOrigen(origen, 1000)) {
        setStoredServerOrigin(origen);
        return origen;
      }
    }

    // 2. Identificar dinámicamente la subred actual del celular (vía puente Android)
    //    y, si no está disponible, usar subredes conocidas + comunes.
    const nativeIp = getNativeLocalIpv4();
    const origenReferencia = getStoredServerOrigin() || getDefaultBuildOrigin() || '';
    const matchRef = origenReferencia.match(/http:\/\/(\d+\.\d+\.\d+)\.(\d+)/);

    const subredesAExplorar: Array<{ subred: string; octetoRef: number }> = [];
    const agregarSubred = (subred: string, octetoRef: number) => {
      if (!subredesAExplorar.some((s) => s.subred === subred)) {
        subredesAExplorar.push({ subred, octetoRef });
      }
    };

    if (nativeIp) {
      const partes = nativeIp.split('.');
      agregarSubred(`${partes[0]}.${partes[1]}.${partes[2]}`, parseInt(partes[3], 10));
    }
    if (matchRef) {
      agregarSubred(matchRef[1], parseInt(matchRef[2], 10));
    }
    // Respaldo para las redes Wi-Fi / hotspot más frecuentes si el puente nativo no reporta IP
    for (const fallback of ['192.168.1', '192.168.0', '192.168.100', '192.168.43', '172.20.10', '10.0.0']) {
      agregarSubred(fallback, 50);
    }

    // Si conocemos la subred exacta del celular, escanear rango completo (2..254); en respaldos, rango DHCP común
    const batchSize = 8;
    for (let sIdx = 0; sIdx < subredesAExplorar.length; sIdx++) {
      const { subred, octetoRef } = subredesAExplorar[sIdx];
      const esSubredExacta = Boolean(nativeIp && sIdx === 0);
      const octetosPriorizados: number[] = [];

      for (let delta = 1; delta <= 25; delta++) {
        if (octetoRef + delta <= 254) octetosPriorizados.push(octetoRef + delta);
        if (octetoRef - delta >= 2) octetosPriorizados.push(octetoRef - delta);
      }

      const maxOcteto = esSubredExacta ? 254 : 150;
      for (let i = 2; i <= maxOcteto; i++) {
        if (!octetosPriorizados.includes(i) && i !== octetoRef) {
          octetosPriorizados.push(i);
        }
      }

      for (let idx = 0; idx < octetosPriorizados.length; idx += batchSize) {
        const lote = octetosPriorizados.slice(idx, idx + batchSize);
        const resultados = await Promise.all(
          lote.map((octeto) => {
            const cand = `http://${subred}.${octeto}:3000`;
            return verificarHealthEnOrigen(cand, 400).then((ok) => (ok ? cand : null));
          })
        );
        const encontrado = resultados.find((r) => r !== null);
        if (encontrado) {
          setStoredServerOrigin(encontrado);
          return encontrado;
        }
      }

      // Si ya escaneamos la subred exacta del teléfono y no respondió, no perder tiempo en otras subredes
      if (esSubredExacta) {
        break;
      }
    }

    return null;
  })();

  try {
    return await descubrimientoEnCurso;
  } finally {
    descubrimientoEnCurso = null;
  }
}

export async function probarConexionServidor(rawOrigin?: string): Promise<{
  ok: boolean;
  url: string;
  database?: string;
  error?: string;
}> {
  const origin = rawOrigin !== undefined ? normalizeServerOrigin(rawOrigin) : getStoredServerOrigin();
  const healthUrl = origin
    ? `${origin}/health`
    : resolveBaseUrl().replace(/\/api$/, '') + '/health';

  try {
    if (isNativeApp()) {
      const resp = await CapacitorHttp.get({
        url: healthUrl,
        connectTimeout: 4000,
        readTimeout: 4000,
      });
      const data = typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data;
      if (resp.status >= 200 && resp.status < 300 && data?.status === 'ok') {
        return {
          ok: true,
          url: healthUrl,
          database: data.database,
        };
      }
      return {
        ok: false,
        url: healthUrl,
        error: `El servidor respondió con estado HTTP ${resp.status}.`,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(healthUrl, { signal: controller.signal });
    clearTimeout(timer);

    const data = await resp.json().catch(() => null);
    if (resp.ok && data?.status === 'ok') {
      return {
        ok: true,
        url: healthUrl,
        database: data.database,
      };
    }
    return {
      ok: false,
      url: healthUrl,
      error: `El servidor respondió con estado HTTP ${resp.status}.`,
    };
  } catch {
    return {
      ok: false,
      url: healthUrl,
      error:
        'No se pudo conectar. Verifica que el celular y la PC estén en el mismo Wi-Fi, que iniciar_sistema.bat esté activo y que ejecutaste abrir_puerto_firewall_3000.bat.',
    };
  }
}

export class ApiError extends Error {
  statusCode: number;
  detalles?: any;

  constructor(message: string, statusCode: number, detalles?: any) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.detalles = detalles;
  }
}

interface RequestOptions extends RequestInit {
  skipAuth?: boolean;
}

export function getStoredToken(): string | null {
  return localStorage.getItem('rezola_token');
}

export function setStoredToken(token: string): void {
  localStorage.setItem('rezola_token', token);
}

export function removeStoredToken(): void {
  localStorage.removeItem('rezola_token');
  localStorage.removeItem('rezola_usuario');
}

async function ejecutarPeticion(
  endpoint: string,
  options: RequestOptions
): Promise<{ ok: boolean; status: number; data: any }> {
  const baseUrl = resolveBaseUrl();
  const url = endpoint.startsWith('http')
    ? endpoint
    : `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (!options.skipAuth) {
    const token = getStoredToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  if (isNativeApp()) {
    const method = (options.method || 'GET').toUpperCase();
    let parsedBody: any = undefined;
    if (typeof options.body === 'string') {
      try {
        parsedBody = JSON.parse(options.body);
      } catch {
        parsedBody = options.body;
      }
    }

    const resp = await CapacitorHttp.request({
      url,
      method,
      headers,
      data: parsedBody,
      connectTimeout: 8000,
      readTimeout: 15000,
    });

    let data = resp.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        // mantener string si no es JSON
      }
    }

    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      data,
    };
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  let json: any = null;
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    try {
      json = await response.json();
    } catch {
      json = null;
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    data: json,
  };
}

export async function request<T = any>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  let result: { ok: boolean; status: number; data: any };

  try {
    result = await ejecutarPeticion(endpoint, options);
  } catch {
    if (isNativeApp()) {
      const detectado = await autoDetectarServidorLocal();
      if (detectado) {
        try {
          result = await ejecutarPeticion(endpoint, options);
        } catch {
          throw new ApiError(
            `No se pudo conectar con el servidor detectado (${detectado}). Verifica que iniciar_sistema.bat siga activo.`,
            0
          );
        }
      } else {
        throw new ApiError(
          'No se encontró el servidor Rezola en tu Wi-Fi. Verifica que tu celular y PC estén en la misma red, que iniciar_sistema.bat esté activo y que hayas ejecutado abrir_puerto_firewall_3000.bat.',
          0
        );
      }
    } else if (getStoredServerOrigin()) {
      // Si en navegador web había una IP guardada de otra red, limpiarla y reintentar vía proxy /api
      setStoredServerOrigin('');
      try {
        result = await ejecutarPeticion(endpoint, options);
      } catch {
        throw new ApiError(
          'No se pudo conectar con el servidor. Verifique su conexión de red o que el backend esté en ejecución.',
          0
        );
      }
    } else {
      throw new ApiError(
        'No se pudo conectar con el servidor. Verifique su conexión de red o que el backend esté en ejecución.',
        0
      );
    }
  }

  if (!result.ok) {
    if (result.status === 401 && !options.skipAuth) {
      removeStoredToken();
      window.dispatchEvent(new CustomEvent('rezola:auth-expired'));
    }

    const mensaje =
      result.data?.error || result.data?.mensaje || `Error en la solicitud (${result.status})`;
    throw new ApiError(mensaje, result.status, result.data?.detalles);
  }

  return result.data;
}

export const api = {
  get: <T = any>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: 'GET' }),

  post: <T = any>(endpoint: string, body?: any, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    }),

  put: <T = any>(endpoint: string, body?: any, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    }),

  patch: <T = any>(endpoint: string, body?: any, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    }),

  delete: <T = any>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: 'DELETE' }),
};
