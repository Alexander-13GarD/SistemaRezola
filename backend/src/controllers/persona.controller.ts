import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import * as personaService from '../services/persona.service';
import { TipoDocumento } from '../types/persona';

// Validador para búsqueda por parámetros de URL
const buscarParamsSchema = z.object({
  tipo: z.enum(['DNI', 'CE', 'PAS'], {
    errorMap: () => ({ message: 'El tipo de documento debe ser DNI, CE o PAS' })
  }),
  numero: z.string().min(4).max(15)
}).refine((data) => {
  if (data.tipo === 'DNI') {
    return /^\d{8}$/.test(data.numero);
  }
  return true;
}, {
  message: 'El DNI debe contener exactamente 8 dígitos numéricos',
  path: ['numero']
});

// Validador para crear nueva persona
const crearPersonaSchema = z.object({
  tipo_documento: z.enum(['DNI', 'CE', 'PAS'], {
    errorMap: () => ({ message: 'El tipo de documento debe ser DNI, CE o PAS' })
  }),
  numero_documento: z.string().min(4).max(15),
  nombres: z.string().min(2, 'Los nombres deben tener al menos 2 caracteres').max(100),
  apellidos: z.string().min(2, 'Los apellidos deben tener al menos 2 caracteres').max(100)
}).refine((data) => {
  if (data.tipo_documento === 'DNI') {
    return /^\d{8}$/.test(data.numero_documento);
  }
  return true;
}, {
  message: 'El DNI debe contener exactamente 8 dígitos numéricos',
  path: ['numero_documento']
});

// Validador para actualizar persona (RF B08: admite motivo y version de control de concurrencia)
const actualizarPersonaSchema = z.object({
  nombres: z.string().min(2).max(100),
  apellidos: z.string().min(2).max(100),
  motivo: z.string().min(3, 'El motivo de corrección debe tener al menos 3 caracteres').max(500).optional(),
  version: z.string().max(30).optional()
});

/**
 * Busca una persona por tipo y número exacto de documento
 * GET /api/personas/:tipo/:numero
 */
export const buscar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tipoNormalizado = req.params.tipo.toUpperCase();
    const numeroNormalizado = req.params.numero.trim();

    const validation = buscarParamsSchema.safeParse({
      tipo: tipoNormalizado,
      numero: numeroNormalizado
    });

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Parámetros de búsqueda inválidos',
        detalles: validation.error.format()
      });
    }

    const resultado = await personaService.buscarPorDocumento(
      validation.data.tipo as TipoDocumento,
      validation.data.numero
    );

    if (!resultado.persona) {
      return res.status(404).json({
        success: false,
        encontrado: false,
        mensaje: `No existe registro para ${validation.data.tipo} ${validation.data.numero}. Se requiere que el operador solicite y confirme nombres y apellidos antes de registrarla.`
      });
    }

    res.status(200).json({
      success: true,
      encontrado: true,
      data: resultado.persona,
      tieneAccesoAbierto: resultado.tieneAccesoAbierto,
      idAccesoActivo: resultado.idAccesoActivo
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Registra una nueva persona cuando se verifican sus nombres y apellidos
 * POST /api/personas
 */
export const crear = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = crearPersonaSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de persona inválidos',
        detalles: validation.error.format()
      });
    }

    const nuevaPersona = await personaService.crearPersona(validation.data);

    res.status(201).json({
      success: true,
      mensaje: 'Persona registrada exitosamente',
      data: nuevaPersona
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Actualiza los nombres y apellidos de una persona con trazabilidad y control de versión (RF B08)
 * PUT /api/personas/:id
 */
export const actualizar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idPersona = parseInt(req.params.id, 10);
    if (isNaN(idPersona)) {
      return res.status(400).json({
        success: false,
        error: 'ID de persona inválido'
      });
    }

    const validation = actualizarPersonaSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos para actualización inválidos',
        detalles: validation.error.format()
      });
    }

    const personaActualizada = await personaService.actualizarPersona(
      idPersona,
      validation.data,
      req.user?.id_usuario
    );

    res.status(200).json({
      success: true,
      mensaje: 'Datos de la persona actualizados exitosamente',
      data: personaActualizada
    });
  } catch (error) {
    next(error);
  }
};
