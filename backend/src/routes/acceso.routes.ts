import { Router } from 'express';
import * as accesoController from '../controllers/acceso.controller';
import * as reporteController from '../controllers/reporte.controller';
import { authenticateToken, authorizeRoles } from '../middlewares/auth.middleware';

const router = Router();

// Todas las operaciones requieren autenticación con JWT
router.use(authenticateToken);

// 1. Operaciones de módulo de hospitalización: Exclusivas para VIGILANTE con turno vigente
router.post('/entrada', authorizeRoles('VIGILANTE'), accesoController.registrarEntrada);
router.post('/salida', authorizeRoles('VIGILANTE'), accesoController.registrarSalida);

// 2. Regularización administrativa, horario límite y cierre masivo: Exclusivo ADMINISTRADOR
router.post('/:id/regularizaciones', authorizeRoles('ADMINISTRADOR'), accesoController.regularizarAcceso);
router.get('/horario-visitas', authorizeRoles('ADMINISTRADOR', 'VIGILANTE', 'ESTADISTICA'), accesoController.obtenerHorarioVisitas);
router.put('/horario-visitas', authorizeRoles('ADMINISTRADOR'), accesoController.actualizarHorarioVisitas);
router.post('/cerrar-masivo', authorizeRoles('ADMINISTRADOR'), accesoController.cerrarVisitasMasivo);

// Stream en tiempo real (SSE) para actualización automática de Inicio y Visitantes
router.get('/eventos', authorizeRoles('ADMINISTRADOR', 'VIGILANTE', 'ESTADISTICA'), accesoController.suscribirEventos);

// 3. Consultas nominales de presentes e historial: VIGILANTE (su módulo) y ADMINISTRADOR (todos)
router.get(
  '/presentes',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE'),
  reporteController.listarPresentes
);

router.get(
  '/historial',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE'),
  reporteController.listarHistorial
);

// 4. Indicadores agregados de aforo y reportes: Disponibles también para ESTADISTICA
router.get(
  '/aforo',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE', 'ESTADISTICA'),
  reporteController.consultarAforo
);

router.get(
  '/reportes',
  authorizeRoles('ADMINISTRADOR', 'ESTADISTICA'),
  reporteController.generarReporte
);

// 5. Bitácora de auditoría paginada (RF B20: exclusivo ADMINISTRADOR)
router.get(
  '/auditoria',
  authorizeRoles('ADMINISTRADOR'),
  reporteController.listarAuditoria
);

export default router;
