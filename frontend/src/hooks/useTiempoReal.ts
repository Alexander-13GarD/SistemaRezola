import { useEffect, useRef } from 'react';
import { getStoredToken, isNativeApp, resolveBaseUrl } from '../services/api';

const EVENTO_LOCAL = 'rezola:datos-actualizados';

/**
 * Notifica de inmediato a todas las vistas montadas en esta pestaña/app
 * que ocurrió un cambio en pacientes, visitas u horario.
 */
export function notificarCambioDatos(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENTO_LOCAL));
  }
}

/**
 * Suscribe una vista a actualizaciones en tiempo real:
 * - Web: Server-Sent Events (SSE) vía fetch con Authorization Bearer + reconexión automática + respaldo periódico.
 * - Capacitor Android (APK): sondeo ligero de 1 sola petición controlada (compatible con CapacitorHttp sin saturar hilos).
 * - Siempre escucha eventos locales inmediatos (`notificarCambioDatos`).
 */
export function useTiempoReal(onActualizar: () => void, intervaloRespaldoMs = 15000): void {
  const callbackRef = useRef(onActualizar);

  useEffect(() => {
    callbackRef.current = onActualizar;
  }, [onActualizar]);

  useEffect(() => {
    let activo = true;
    let debounceTimer: number | null = null;

    const disparar = () => {
      if (!activo) return;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        if (activo) {
          callbackRef.current();
        }
      }, 150);
    };

    const handleEventoLocal = () => disparar();
    window.addEventListener(EVENTO_LOCAL, handleEventoLocal);

    // En Capacitor Android (APK), CapacitorHttp no soporta streams SSE abiertos;
    // usamos sondeo limpio cada 6s (sin concurrencia explosiva) + eventos locales.
    if (isNativeApp()) {
      const pollId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          callbackRef.current();
        }
      }, Math.min(intervaloRespaldoMs, 6000));

      return () => {
        activo = false;
        window.removeEventListener(EVENTO_LOCAL, handleEventoLocal);
        window.clearInterval(pollId);
        if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      };
    }

    // En navegador web: conectar stream SSE autenticado con reconexión automática
    let abortController: AbortController | null = null;
    let reconnectTimer: number | null = null;

    const conectarSSE = async () => {
      if (!activo) return;
      const token = getStoredToken();
      if (!token) return;

      abortController = new AbortController();
      const baseUrl = resolveBaseUrl();
      const url = `${baseUrl}/accesos/eventos`;

      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: abortController.signal,
        });

        if (!response.ok || !response.body) {
          throw new Error(`SSE HTTP ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (activo) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const bloques = buffer.split('\n\n');
          buffer = bloques.pop() || '';

          for (const bloque of bloques) {
            if (bloque.includes('event: actualizacion')) {
              disparar();
            }
          }
        }
      } catch {
        // Silencioso si se aborta al desmontar o si se reconecta tras caída temporal
      }

      if (activo) {
        reconnectTimer = window.setTimeout(() => {
          conectarSSE();
        }, 4000);
      }
    };

    conectarSSE();

    // Respaldo periódico suave para cambios externos directos en SQL Server (ej. altas/ingresos de pacientes)
    const fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        callbackRef.current();
      }
    }, intervaloRespaldoMs);

    return () => {
      activo = false;
      window.removeEventListener(EVENTO_LOCAL, handleEventoLocal);
      abortController?.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearInterval(fallbackTimer);
    };
  }, [intervaloRespaldoMs]);
}
