import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import * as reporteService from '../services/reporte.service';

const filtroPresentesSchema = z.object({
  id_area: z.coerce.number().int().positive().optional(),
  busqueda: z.string().trim().optional(),
  todos: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === '1' || v === 'true')
    .optional(),
  pagina: z.coerce.number().int().positive().optional().default(1),
  limite: z.coerce.number().int().positive().max(100).optional().default(50)
});

const filtroReporteSchema = z.object({
  fecha_inicio: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_inicio debe ser una fecha u hora válida (ISO 8601 o YYYY-MM-DD)'
  }).optional(),
  fecha_fin: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_fin debe ser una fecha u hora válida (ISO 8601 o YYYY-MM-DD)'
  }).optional(),
  id_area: z.coerce.number().int().positive().optional()
});

/**
 * Consulta la lista de visitantes actualmente dentro del hospital
 * GET /api/accesos/presentes
 */
export const listarPresentes = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = filtroPresentesSchema.safeParse(req.query);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Parámetros de consulta inválidos',
        detalles: validation.error.format()
      });
    }

    const resultado = await reporteService.listarPresentes(validation.data, req.user);

    res.status(200).json({
      success: true,
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Consulta el estado del aforo en tiempo real por cada módulo de hospitalización
 * GET /api/accesos/aforo
 */
export const consultarAforo = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const aforo = await reporteService.consultarAforo();
    res.status(200).json({
      success: true,
      data: aforo
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Genera el reporte estadístico de ingresos y tiempos por intervalo de fechas
 * GET /api/accesos/reportes
 */
export const generarReporte = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = filtroReporteSchema.safeParse(req.query);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Parámetros de reporte inválidos',
        detalles: validation.error.format()
      });
    }

    const fechaFin = validation.data.fecha_fin || new Date().toISOString();
    const fechaInicio = validation.data.fecha_inicio || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    if (new Date(fechaInicio) > new Date(fechaFin)) {
      return res.status(400).json({
        success: false,
        error: 'La fecha de inicio no puede ser posterior a la fecha de fin'
      });
    }

    const reporte = await reporteService.generarReporte({
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      id_area: validation.data.id_area
    });

    res.status(200).json({
      success: true,
      data: reporte
    });
  } catch (error) {
    next(error);
  }
};

const filtroHistorialSchema = z.object({
  id_area: z.coerce.number().int().positive().optional(),
  busqueda: z.string().trim().optional(),
  estado: z.enum(['TODOS', 'DENTRO', 'SALIO']).optional().default('TODOS'),
  fecha_inicio: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_inicio debe ser una fecha válida (ISO 8601 o YYYY-MM-DD)'
  }).optional(),
  fecha_fin: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_fin debe ser una fecha válida (ISO 8601 o YYYY-MM-DD)'
  }).optional(),
  pagina: z.coerce.number().int().positive().optional().default(1),
  limite: z.coerce.number().int().positive().max(100).optional().default(50)
});

/**
 * Consulta el historial detallado de accesos registrados
 * GET /api/accesos/historial
 */
export const listarHistorial = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = filtroHistorialSchema.safeParse(req.query);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Parámetros de consulta de historial inválidos',
        detalles: validation.error.format()
      });
    }

    const resultado = await reporteService.listarHistorial(validation.data, req.user);

    res.status(200).json({
      success: true,
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};

const filtroAuditoriaSchema = z.object({
  evento: z.string().trim().optional(),
  id_usuario: z.coerce.number().int().positive().optional(),
  id_acceso: z.coerce.number().int().positive().optional(),
  fecha_inicio: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_inicio debe ser una fecha válida (ISO 8601 o YYYY-MM-DD)'
  }).optional(),
  fecha_fin: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_fin debe ser una fecha válida (ISO 8601 o YYYY-MM-DD)'
  }).optional(),
  pagina: z.coerce.number().int().positive().optional().default(1),
  limite: z.coerce.number().int().positive().max(100).optional().default(50)
});

/**
 * Consulta la bitácora de auditoría con filtros y paginación (RF B20 - Solo ADMINISTRADOR)
 * GET /api/auditoria (y GET /api/accesos/auditoria)
 */
export const listarAuditoria = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = filtroAuditoriaSchema.safeParse(req.query);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Parámetros de consulta de auditoría inválidos',
        detalles: validation.error.format()
      });
    }

    const resultado = await reporteService.listarAuditoria(validation.data);

    res.status(200).json({
      success: true,
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};
