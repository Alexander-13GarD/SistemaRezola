import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import * as authService from '../services/auth.service';

const loginSchema = z.object({
  nombre_usuario: z.string().min(3, 'El nombre de usuario debe tener al menos 3 caracteres'),
  password: z.string().min(4, 'La contraseña debe tener al menos 4 caracteres')
});

const cambiarPasswordSchema = z.object({
  password_actual: z.string().min(4, 'Debe indicar su contraseña actual'),
  password_nueva: z.string().min(6, 'La nueva contraseña debe tener al menos 6 caracteres').max(100)
});

/**
 * Controlador para inicio de sesión de operadores
 * POST /api/auth/login
 */
export const login = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = loginSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de inicio de sesión inválidos',
        detalles: validation.error.format()
      });
    }

    const { nombre_usuario, password } = validation.data;
    const result = await authService.login(nombre_usuario, password);

    res.status(200).json({
      success: true,
      mensaje: 'Inicio de sesión exitoso',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controlador para verificar el usuario autenticado a partir de su token
 * y comprobar en base de datos que su cuenta continúa activa y su turno actual.
 * GET /api/auth/me
 */
export const me = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'No autenticado'
      });
    }

    const perfilActualizado = await authService.obtenerPerfilActivo(req.user.id_usuario);

    res.status(200).json({
      success: true,
      data: perfilActualizado
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controlador para cierre de sesión confirmado en servidor (RF B03)
 * POST /api/auth/logout
 */
export const logout = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (req.user) {
      await authService.logout(req.user.id_usuario, token);
    }
    res.status(200).json({
      success: true,
      mensaje: 'Sesión cerrada exitosamente'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controlador para que el operador cambie su propia contraseña (RF B05)
 * PUT /api/auth/password
 */
export const cambiarPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'No autenticado'
      });
    }

    const validation = cambiarPasswordSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Datos de cambio de contraseña inválidos',
        detalles: validation.error.format()
      });
    }

    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    await authService.cambiarPasswordPropia(
      req.user.id_usuario,
      validation.data.password_actual,
      validation.data.password_nueva,
      token
    );

    res.status(200).json({
      success: true,
      mensaje: 'Contraseña actualizada exitosamente. Las sesiones previas han sido revocadas.'
    });
  } catch (error) {
    next(error);
  }
};
