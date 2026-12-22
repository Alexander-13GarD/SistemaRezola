import { Response } from 'express';

export type TipoEventoTiempoReal =
  | 'visita_entrada'
  | 'visita_salida'
  | 'visita_regularizada'
  | 'cierre_masivo'
  | 'horario_actualizado'
  | 'actualizacion_general';

interface ClienteSSE {
  id: number;
  res: Response;
}

let secuenciaCliente = 1;
const clientes = new Map<number, ClienteSSE>();

/**
 * Registra una conexión Server-Sent Events (SSE) para actualizaciones en tiempo real del Dashboard y Visitantes.
 */
export const registrarClienteSSE = (res: Response): number => {
  const id = secuenciaCliente++;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Evento inicial de conexión confirmada
  res.write(`event: conectado\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

  clientes.set(id, { id, res });

  // Heartbeat cada 25 segundos para mantener viva la conexión a través de proxies
  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      clientes.delete(id);
    }
  }, 25000);

  res.on('close', () => {
    clearInterval(heartbeat);
    clientes.delete(id);
  });

  return id;
};

/**
 * Emite un evento en tiempo real a todos los clientes suscritos (Dashboard Inicio, Visitantes, Monitoreo).
 */
export const emitirEventoTiempoReal = (
  tipo: TipoEventoTiempoReal,
  detalle: Record<string, any> = {}
): void => {
  const payload = JSON.stringify({
    tipo,
    timestamp: new Date().toISOString(),
    ...detalle
  });

  for (const [id, cliente] of clientes.entries()) {
    try {
      cliente.res.write(`event: actualizacion\ndata: ${payload}\n\n`);
    } catch {
      clientes.delete(id);
    }
  }
};
