import { Router } from 'express';
import * as catalogoController from '../controllers/catalogo.controller';
import { authenticateToken, authorizeRoles } from '../middlewares/auth.middleware';

const router = Router();

// Todas las rutas de catálogos requieren autenticación
router.use(authenticateToken);

// Obtener los 4 módulos de hospitalización y motivos activos
router.get(
  '/',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE', 'ESTADISTICA'),
  catalogoController.obtenerCatalogos
);

// Obtener pacientes en hospitalización activa (con cama o cama pendiente)
router.get(
  '/hospitalizaciones',
  authorizeRoles('ADMINISTRADOR', 'VIGILANTE'),
  catalogoController.obtenerHospitalizaciones
);

// RF B25: Sugerir pacientes vinculados familiarmente al visitante en el módulo del vigilante
router.get(
  '/pacientes-sugeridos/:idVisitante',
  authorizeRoles('VIGILANTE'),
  catalogoController.sugerirFamiliares
);

// RF B26: Buscar manualmente pacientes por nombre/apellido en el módulo del vigilante
router.get(
  '/pacientes/buscar',
  authorizeRoles('VIGILANTE'),
  catalogoController.buscarPacientes
);

// RF B27: Gestión de turnos operativos por módulo de hospitalización (Solo ADMINISTRADOR)
router.get(
  '/turnos',
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.listarTurnos
);

router.post(
  '/turnos',
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.asignarTurno
);

router.post(
  '/turnos/:id/cerrar',
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.cerrarTurno
);

// RF B25: Gestión de vínculos familiares explícitos (Solo ADMINISTRADOR)
router.post(
  '/vinculos-familiares',
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.guardarVinculoFamiliar
);

// RF B09: Actualizar capacidad opcional (limite_visitantes) o estado de un área de servicio (Solo ADMINISTRADOR)
router.patch(
  '/areas/:id',
  authorizeRoles('ADMINISTRADOR'),
  catalogoController.actualizarArea
);

export default router;
