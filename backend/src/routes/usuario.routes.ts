import { Router } from 'express';
import * as usuarioController from '../controllers/usuario.controller';
import { authenticateToken, authorizeRoles } from '../middlewares/auth.middleware';

const router = Router();

// Todas las rutas de gestión de operadores requieren autenticación y rol ADMINISTRADOR
router.use(authenticateToken);
router.use(authorizeRoles('ADMINISTRADOR'));

// Listar todos los operadores (RF B04)
router.get('/', usuarioController.listar);

// Crear un nuevo operador (VIGILANTE, ESTADISTICA, ADMINISTRADOR) (RF B04)
router.post('/', usuarioController.crear);

// Habilitar o deshabilitar operador con protección del último administrador (RF B04)
router.patch('/:id/estado', usuarioController.cambiarEstado);

// Restablecer contraseña de un operador (RF B05)
router.post('/:id/restablecer-password', usuarioController.restablecerPassword);

export default router;
