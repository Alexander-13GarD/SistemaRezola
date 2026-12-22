import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { authenticateToken } from '../middlewares/auth.middleware';

const router = Router();

// Ruta pública para iniciar sesión (RF B01, RNF B05)
router.post('/login', authController.login);

// Ruta protegida para consultar los datos del usuario autenticado actual y su módulo activo (RF B02)
router.get('/me', authenticateToken, authController.me);

// Ruta protegida para cierre de sesión auditado con revocación en SesionOperador (RF B03)
router.post('/logout', authenticateToken, authController.logout);

// Ruta protegida para cambio de contraseña propia con revocación de sesiones previas (RF B05)
router.put('/password', authenticateToken, authController.cambiarPassword);

export default router;
