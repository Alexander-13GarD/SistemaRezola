import { Router } from 'express';
import authRoutes from './auth.routes';
import usuarioRoutes from './usuario.routes';
import catalogoRoutes from './catalogo.routes';
import personaRoutes from './persona.routes';
import accesoRoutes from './acceso.routes';
import * as reporteController from '../controllers/reporte.controller';
import * as catalogoController from '../controllers/catalogo.controller';
import { authenticateToken, authorizeRoles } from '../middlewares/auth.middleware';

const router = Router();

router.use('/auth', authRoutes);
router.use('/usuarios', usuarioRoutes);
router.use('/catalogos', catalogoRoutes);

// Alias directos del contrato de referencia SRS 1.3 (Sección 12)
router.get(
  '/personas/:idVisitante/pacientes-sugeridos',
  authenticateToken,
  authorizeRoles('VIGILANTE'),
  catalogoController.sugerirFamiliares
);

router.use('/personas', personaRoutes);
router.use('/accesos', accesoRoutes);

router.get(
  '/auditoria',
  authenticateToken,
  authorizeRoles('ADMINISTRADOR'),
  reporteController.listarAuditoria
);

router.get(
  '/pacientes',
  authenticateToken,
  authorizeRoles('VIGILANTE'),
  catalogoController.buscarPacientes
);

router.get(
  '/asignaciones',
  authenticateToken,
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.listarTurnos
);

router.post(
  '/asignaciones',
  authenticateToken,
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.asignarTurno
);

router.post(
  '/asignaciones/:id/cerrar',
  authenticateToken,
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.cerrarTurno
);

router.post(
  '/vinculos-familiares',
  authenticateToken,
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.guardarVinculoFamiliar
);

export default router;
