import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { JwtPayload } from '../types/auth';
import { estaTokenRevocado, estaUsuarioInhabilitado } from '../services/auth.service';

/**
 * Middleware para autenticar peticiones HTTP mediante JSON Web Token (JWT).
 * Verifica firma, expiración, revocación de sesión (RF B03) y estado activo de la cuenta (RF B02).
 * Espera el encabezado: Authorization: Bearer <token>
 */
export const authenticateToken = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Formato: Bearer <token>

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Token de autenticación no proporcionado'
    });
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;

    if (estaTokenRevocado(token)) {
      return res.status(401).json({
        success: false,
        error: 'La sesión fue cerrada o revocada. Por favor inicie sesión nuevamente.'
      });
    }

    if (estaUsuarioInhabilitado(decoded.id_usuario)) {
      return res.status(403).json({
        success: false,
        error: 'Su cuenta ha sido deshabilitada por el administrador.'
      });
    }

    // Adjuntar la identidad confiable extraída del token al objeto request
    req.user = decoded;
    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'El token ha expirado. Por favor inicie sesión nuevamente.'
      });
    }

    return res.status(401).json({
      success: false,
      error: 'Token inválido o corrupto.'
    });
  }
};

/**
 * Middleware para autorización basada en roles (RBAC).
 * Verifica que el rol del usuario autenticado coincida con alguno de los roles permitidos.
 */
export const authorizeRoles = (...rolesPermitidos: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Usuario no autenticado'
      });
    }

    if (!rolesPermitidos.includes(req.user.rol)) {
      return res.status(403).json({
        success: false,
        error: `Acceso denegado: Se requiere uno de los roles [${rolesPermitidos.join(', ')}]. Su rol actual es ${req.user.rol}.`
      });
    }

    next();
  };
};
