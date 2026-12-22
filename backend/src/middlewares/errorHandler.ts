import { Request, Response, NextFunction } from 'express';

// Interface básica para manejar errores con código de estado
export interface AppError extends Error {
  statusCode?: number;
}

/**
 * Middleware centralizado para el manejo de errores.
 * Atrapa excepciones lanzadas en las rutas y formatea la salida de forma segura.
 */
export const errorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  console.error('🔥 Error en el sistema:', err.message);

  const statusCode = err.statusCode || 500;
  
  // No exponer detalles de la BD en producción para errores 500
  const message = process.env.NODE_ENV === 'production' && statusCode === 500
    ? 'Error interno del servidor'
    : err.message;

  res.status(statusCode).json({
    success: false,
    error: message
  });
};
