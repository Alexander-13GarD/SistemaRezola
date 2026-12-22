import { Router } from 'express';
import * as personaController from '../controllers/persona.controller';
import { authenticateToken, authorizeRoles } from '../middlewares/auth.middleware';

const router = Router();

// Todas las operaciones sobre personas requieren autenticación
router.use(authenticateToken);

// Buscar persona por tipo y número de documento (VIGILANTE y ADMINISTRADOR; ESTADISTICA no tiene acceso nominal)
router.get(
  '/:tipo/:numero',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE'),
  personaController.buscar
);

// Registrar nueva persona (ADMINISTRADOR y VIGILANTE)
router.post(
  '/',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE'),
  personaController.crear
);

// Actualizar nombres y apellidos de una persona (ADMINISTRADOR y VIGILANTE)
router.put(
  '/:id',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE'),
  personaController.actualizar
);

export default router;
