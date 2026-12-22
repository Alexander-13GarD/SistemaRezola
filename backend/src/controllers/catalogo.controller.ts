import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import * as catalogoService from '../services/catalogo.service';

const asignarTurnoSchema = z.object({
  id_usuario: z.number({ required_error: 'id_usuario es requerido' }).int().positive(),
  id_area: z.number({ required_error: 'id_area es requerido' }).int().positive(),
  inicio_utc: z.string().optional(),
  fin_utc: z.string().optional(),
  reemplazar_existente: z.boolean().optional().default(true)
});

const cerrarTurnoSchema = z.object({
  motivo: z.string().min(3, 'Indique el motivo del cierre de turno').max(200)
});

const guardarVinculoSchema = z.object({
  id_visitante: z.coerce.number({ required_error: 'id_visitante es requerido' }).int().positive(),
  id_paciente: z.coerce.number({ required_error: 'id_paciente es requerido' }).int().positive(),
  parentesco: z.string().min(2, 'El parentesco es obligatorio').max(40),
  sustento: z.string().min(3, 'El sustento es obligatorio').max(200),
  activo: z.boolean().optional().default(true)
});

const actualizarAreaSchema = z.object({
  limite_visitantes: z.number().int().positive('El límite de visitantes debe ser un entero positivo o null').nullable().optional(),
  activo: z.boolean().optional()
});

/**
 * Retorna todos los catálogos activos (módulos de hospitalización y motivos).
 * GET /api/catalogos
 */
export const obtenerCatalogos = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const catalogos = await catalogoService.obtenerCatalogosActivos();
    res.status(200).json({
      success: true,
      data: catalogos
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Retorna la lista de hospitalizaciones activas en el módulo asignado al vigilante (o todas para admin).
 * GET /api/catalogos/hospitalizaciones
 */
export const obtenerHospitalizaciones = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idAreaParam = req.query.id_area ? parseInt(String(req.query.id_area), 10) : undefined;
    const todosParam = req.query.todos === '1' || req.query.todos === 'true';

    const hospitalizaciones = await catalogoService.obtenerHospitalizacionesActivas(
      req.user?.id_usuario,
      req.user?.rol,
      {
        id_area: idAreaParam && !isNaN(idAreaParam) ? idAreaParam : undefined,
        todos: todosParam
      }
    );
    res.status(200).json({
      success: true,
      data: hospitalizaciones
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Sugiere pacientes internados en el módulo del vigilante vinculados familiarmente al visitante (RF B25).
 * GET /api/catalogos/pacientes-sugeridos/:idVisitante
 */
export const sugerirFamiliares = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idVisitante = parseInt(req.params.idVisitante, 10);
    if (isNaN(idVisitante) || idVisitante <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Identificador de visitante inválido'
      });
    }

    const sugeridos = await catalogoService.sugerirPacientesPorVinculo(
      req.user!.id_usuario,
      idVisitante
    );
    res.status(200).json({
      success: true,
      data: sugeridos
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Busca manualmente pacientes por nombre o apellido en el módulo del vigilante (RF B26).
 * GET /api/catalogos/pacientes/buscar?nombre=...
 */
export const buscarPacientes = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const nombre = typeof req.query.nombre === 'string' ? req.query.nombre.trim() : '';
    if (!nombre) {
      return res.status(400).json({
        success: false,
        error: 'Escriba un nombre o apellido para buscar pacientes.'
      });
    }

    const pacientes = await catalogoService.buscarPacientesPorNombre(req.user!.id_usuario, nombre);
    res.status(200).json({
      success: true,
      data: pacientes
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Lista los turnos operativos por módulo de hospitalización.
 * GET /api/catalogos/turnos
 */
export const listarTurnos = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const turnos = await catalogoService.listarTurnos();
    res.status(200).json({
      success: true,
      data: turnos
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Asigna un vigilante a uno de los 4 módulos de hospitalización (RF B27).
 * POST /api/catalogos/turnos
 */
export const asignarTurno = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = asignarTurnoSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de asignación de turno inválidos',
        detalles: validation.error.format()
      });
    }

    const turno = await catalogoService.asignarTurnoModulo(req.user!.id_usuario, validation.data);
    res.status(201).json({
      success: true,
      mensaje: 'Módulo de hospitalización asignado exitosamente al vigilante',
      data: turno
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Cierra un turno operativo activo.
 * POST /api/catalogos/turnos/:id/cerrar
 */
export const cerrarTurno = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idTurno = parseInt(req.params.id, 10);
    if (isNaN(idTurno) || idTurno <= 0) {
      return res.status(400).json({
        success: false,
        error: 'ID de turno inválido'
      });
    }

    const validation = cerrarTurnoSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Indique un motivo válido para cerrar el turno',
        detalles: validation.error.format()
      });
    }

    const turno = await catalogoService.cerrarTurnoModulo(
      req.user!.id_usuario,
      idTurno,
      validation.data.motivo
    );
    res.status(200).json({
      success: true,
      mensaje: 'Turno cerrado correctamente',
      data: turno
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Registra o actualiza un vínculo familiar explícito entre un visitante y un paciente (RF B25).
 * POST /api/catalogos/vinculos-familiares
 */
export const guardarVinculoFamiliar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = guardarVinculoSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de vínculo familiar inválidos',
        detalles: validation.error.format()
      });
    }

    const vinculo = await catalogoService.guardarVinculoFamiliar(
      req.user!.id_usuario,
      validation.data
    );
    res.status(200).json({
      success: true,
      mensaje: 'Vínculo familiar guardado correctamente',
      data: vinculo
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Actualiza la capacidad opcional (limite_visitantes) o el estado de un área de servicio (RF B09).
 * PATCH /api/catalogos/areas/:id
 */
export const actualizarArea = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idArea = parseInt(req.params.id, 10);
    if (isNaN(idArea) || idArea <= 0) {
      return res.status(400).json({
        success: false,
        error: 'ID de área inválido'
      });
    }

    const validation = actualizarAreaSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de actualización de área inválidos',
        detalles: validation.error.format()
      });
    }

    const area = await catalogoService.actualizarAreaServicio(idArea, validation.data);
    res.status(200).json({
      success: true,
      mensaje: 'Configuración del módulo actualizada correctamente',
      data: area
    });
  } catch (error) {
    next(error);
  }
};
