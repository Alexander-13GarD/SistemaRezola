import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import * as accesoService from '../services/acceso.service';
import * as cierreVisitasService from '../services/cierreVisitas.service';
import { registrarClienteSSE } from '../services/realtime.service';

const entradaSchema = z.object({
  id_persona: z.coerce.number({ required_error: 'id_persona es requerido' }).int().positive(),
  id_area: z.coerce.number().int().positive().nullable().optional(),
  id_motivo: z.coerce.number().int().positive().nullable().optional(),
  id_punto: z.coerce.number().int().positive().nullable().optional(),
  metodo: z.enum(['LECTORA', 'CAMARA', 'MANUAL'], {
    errorMap: () => ({ message: 'El método debe ser LECTORA, CAMARA o MANUAL' })
  }),
  id_hospitalizacion: z.coerce.number({ required_error: 'Debe seleccionar el paciente hospitalizado' }).int().positive(),
  clave_solicitud: z.string().uuid().nullable().optional()
});

const salidaSchema = z.object({
  id_persona: z.coerce.number({ required_error: 'id_persona es requerido' }).int().positive(),
  id_punto: z.coerce.number().int().positive().nullable().optional(),
  clave_solicitud: z.string().uuid().nullable().optional()
});

const regularizarSchema = z.object({
  tipo: z.enum(['CERRAR_SALIDA_OMITIDA', 'ANULAR_ENTRADA'], {
    errorMap: () => ({ message: 'El tipo debe ser CERRAR_SALIDA_OMITIDA o ANULAR_ENTRADA' })
  }),
  motivo: z.string().min(15, 'El motivo debe tener al menos 15 caracteres').max(500),
  sustento: z.string().min(2, 'El documento o referencia de sustento es obligatorio').max(200),
  fecha_declarada_utc: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'fecha_declarada_utc debe ser una fecha ISO 8601 válida'
  }).nullable().optional(),
  clave_solicitud: z.string().uuid().nullable().optional()
});

/**
 * Registra el ingreso de un visitante a un paciente hospitalizado en el módulo del vigilante
 * POST /api/accesos/entrada
 */
export const registrarEntrada = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = entradaSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de entrada inválidos',
        detalles: validation.error.format()
      });
    }

    const idUsuarioOperador = req.user!.id_usuario;
    const resultado = await accesoService.registrarEntrada(validation.data, idUsuarioOperador);

    res.status(201).json({
      success: true,
      mensaje: 'Entrada registrada exitosamente',
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Registra la salida de un visitante en el módulo asignado al vigilante
 * POST /api/accesos/salida
 */
export const registrarSalida = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = salidaSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de salida inválidos',
        detalles: validation.error.format()
      });
    }

    const horario = await cierreVisitasService.obtenerHorarioVisitas();
    if (horario.fuera_de_horario && req.user!.rol !== 'ADMINISTRADOR') {
      return res.status(403).json({
        success: false,
        error: `Horario límite de visitas cumplido (${horario.hora_fin_visitas}). El cierre manual fuera de horario está restringido únicamente al Administrador.`
      });
    }

    const idUsuarioOperador = req.user!.id_usuario;
    const resultado = await accesoService.registrarSalida(validation.data, idUsuarioOperador);

    res.status(200).json({
      success: true,
      mensaje: 'Salida registrada exitosamente',
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Regulariza un acceso abierto (cierre por salida omitida o anulación de entrada)
 * POST /api/accesos/:id/regularizaciones (Solo ADMINISTRADOR)
 */
export const regularizarAcceso = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idAcceso = parseInt(req.params.id, 10);
    if (isNaN(idAcceso) || idAcceso <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Identificador de acceso inválido'
      });
    }

    const validation = regularizarSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de regularización inválidos',
        detalles: validation.error.format()
      });
    }

    const idUsuarioAdmin = req.user!.id_usuario;
    const resultado = await accesoService.regularizarAcceso(idAcceso, validation.data, idUsuarioAdmin);

    res.status(200).json({
      success: true,
      mensaje: 'Acceso regularizado y auditado correctamente',
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};

const horarioVisitasSchema = z.object({
  hora_fin_visitas: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora límite debe tener formato HH:mm (ej. 18:00 o 20:00)'),
  cierre_automatico_activo: z.boolean()
});

const cierreMasivoSchema = z.object({
  id_area: z.coerce.number().int().positive().optional(),
  motivo: z.string().min(15, 'Indique un motivo detallado (mínimo 15 caracteres)').max(500),
  sustento: z.string().min(2, 'Indique el sustento administrativo').max(200)
});

/**
 * Stream Server-Sent Events (SSE) para actualización automática en tiempo real del Dashboard y Visitantes
 * GET /api/accesos/eventos
 */
export const suscribirEventos = (req: Request, res: Response) => {
  registrarClienteSSE(res);
};

/**
 * Devuelve la configuración del horario límite de visitas establecida por el Administrador
 * GET /api/accesos/horario-visitas
 */
export const obtenerHorarioVisitas = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const config = await cierreVisitasService.obtenerHorarioVisitas();
    res.status(200).json({
      success: true,
      data: config
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Actualiza el horario límite de visitas y el cierre automático (Solo ADMINISTRADOR)
 * PUT /api/accesos/horario-visitas
 */
export const actualizarHorarioVisitas = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = horarioVisitasSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Formato de horario límite inválido',
        detalles: validation.error.format()
      });
    }

    const actualizado = await cierreVisitasService.actualizarHorarioVisitas(validation.data);
    res.status(200).json({
      success: true,
      mensaje: `Horario límite de visitas actualizado a ${actualizado.hora_fin_visitas} (Hora Perú).`,
      data: actualizado
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Cierra masivamente todas las visitas activas (Solo ADMINISTRADOR)
 * POST /api/accesos/cerrar-masivo
 */
export const cerrarVisitasMasivo = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = cierreMasivoSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de cierre masivo inválidos',
        detalles: validation.error.format()
      });
    }

    const resultado = await cierreVisitasService.cerrarVisitasMasivo({
      id_admin: req.user!.id_usuario,
      id_area: validation.data.id_area,
      motivo: validation.data.motivo.trim(),
      sustento: validation.data.sustento.trim(),
      esAutomatico: false
    });

    res.status(200).json({
      success: true,
      mensaje:
        resultado.cerradas > 0
          ? `Se cerraron ${resultado.cerradas} visita(s) activa(s) correctamente.`
          : 'No se encontraron visitas activas pendientes de cierre.',
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};
