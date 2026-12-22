import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import * as usuarioService from '../services/usuario.service';

const crearUsuarioSchema = z.object({
  codigo_rol: z.enum(['ADMINISTRADOR', 'VIGILANTE', 'ESTADISTICA'], {
    errorMap: () => ({ message: 'El rol debe ser ADMINISTRADOR, VIGILANTE o ESTADISTICA' })
  }),
  nombre_usuario: z.string().min(3).max(50),
  password: z.string().min(6, 'La contraseña debe tener mínimo 6 caracteres'),
  nombres: z.string().min(2).max(100),
  apellidos: z.string().min(2).max(100)
});

const cambiarEstadoSchema = z.object({
  activo: z.boolean({
    required_error: 'El campo activo (booleano) es requerido'
  })
});

const restablecerPasswordSchema = z.object({
  password_nueva: z.string().min(6, 'La nueva contraseña debe tener mínimo 6 caracteres').max(100),
  motivo: z.string().max(500).optional()
});

/**
 * Registra un nuevo operador
 * POST /api/usuarios (Solo ADMINISTRADOR)
 */
export const crear = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = crearUsuarioSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de operador inválidos',
        detalles: validation.error.format()
      });
    }

    const nuevoUsuario = await usuarioService.crearUsuario(validation.data, req.user?.id_usuario);

    res.status(201).json({
      success: true,
      mensaje: 'Operador creado exitosamente',
      data: nuevoUsuario
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Obtiene la lista de todos los operadores
 * GET /api/usuarios (Solo ADMINISTRADOR)
 */
export const listar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const usuarios = await usuarioService.listarUsuarios();
    res.status(200).json({
      success: true,
      data: usuarios
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Habilita o deshabilita un operador (RF B04)
 * PATCH /api/usuarios/:id/estado (Solo ADMINISTRADOR)
 */
export const cambiarEstado = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idUsuario = parseInt(req.params.id, 10);
    if (isNaN(idUsuario)) {
      return res.status(400).json({
        success: false,
        error: 'ID de usuario inválido'
      });
    }

    // Regla de seguridad: Un administrador no puede deshabilitarse a sí mismo
    if (req.user && req.user.id_usuario === idUsuario && req.body.activo === false) {
      return res.status(400).json({
        success: false,
        error: 'No puedes deshabilitar tu propia cuenta de administrador'
      });
    }

    const validation = cambiarEstadoSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Campo activo inválido',
        detalles: validation.error.format()
      });
    }

    const usuarioActualizado = await usuarioService.cambiarEstadoUsuario(
      idUsuario,
      validation.data.activo,
      req.user?.id_usuario
    );

    res.status(200).json({
      success: true,
      mensaje: `Operador ${usuarioActualizado.activo ? 'habilitado' : 'deshabilitado'} correctamente`,
      data: usuarioActualizado
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Restablece la contraseña de un operador mediante acción administrativa restringida (RF B05)
 * POST /api/usuarios/:id/restablecer-password (Solo ADMINISTRADOR)
 */
export const restablecerPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idUsuario = parseInt(req.params.id, 10);
    if (isNaN(idUsuario) || idUsuario <= 0) {
      return res.status(400).json({
        success: false,
        error: 'ID de usuario inválido'
      });
    }

    const validation = restablecerPasswordSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de restablecimiento de contraseña inválidos',
        detalles: validation.error.format()
      });
    }

    const resultado = await usuarioService.restablecerPasswordUsuario(
      idUsuario,
      validation.data.password_nueva,
      req.user!.id_usuario,
      validation.data.motivo
    );

    res.status(200).json({
      success: true,
      mensaje: 'Contraseña restablecida correctamente y sesiones previas revocadas',
      data: resultado
    });
  } catch (error) {
    next(error);
  }
};
