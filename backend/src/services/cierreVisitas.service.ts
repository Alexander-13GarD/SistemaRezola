import sql from 'mssql';
import { getPool } from '../config/db';
import { env } from '../config/env';
import { emitirEventoTiempoReal } from './realtime.service';

export interface ConfigHorarioVisitas {
  hora_fin_visitas: string; // Formato HH:mm en hora de Perú (America/Lima, UTC-5)
  cierre_automatico_activo: boolean;
  hora_peru_actual: string;
  fuera_de_horario: boolean;
  ultima_ejecucion_automatica?: string | null;
}

const OFFSET_PERU_MS = -5 * 60 * 60 * 1000;

let configEnMemoria = {
  hora_fin_visitas: env.HORA_FIN_VISITAS || '18:00',
  cierre_automatico_activo: true,
  ultima_fecha_cierre_peru: '' as string,
  ultima_ejecucion_automatica: null as string | null
};

let tablaAsegurada = false;

/**
 * Obtiene la fecha y hora actual en Perú (America/Lima, UTC-5 fijo sin DST).
 */
export const obtenerAhoraPeru = () => {
  const peru = new Date(Date.now() + OFFSET_PERU_MS);
  const yyyy = peru.getUTCFullYear();
  const mm = String(peru.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(peru.getUTCDate()).padStart(2, '0');
  const hh = String(peru.getUTCHours()).padStart(2, '0');
  const min = String(peru.getUTCMinutes()).padStart(2, '0');

  return {
    fechaYmd: `${yyyy}-${mm}-${dd}`,
    horaHm: `${hh}:${min}`,
    minutosDelDia: peru.getUTCHours() * 60 + peru.getUTCMinutes()
  };
};

const parsearMinutosHm = (hm: string): number => {
  const [h, m] = hm.split(':').map((n) => parseInt(n, 10));
  return (isNaN(h) ? 18 : h) * 60 + (isNaN(m) ? 0 : m);
};

/**
 * Asegura la tabla dbo.ConfiguracionSistema en SQL Server para persistir el horario límite
 * configurado por el Administrador sin romper ninguna tabla existente de RezV2.
 */
const asegurarTablaConfiguracion = async (): Promise<void> => {
  if (tablaAsegurada) return;
  try {
    const pool = await getPool();
    await pool.request().query(`
      IF OBJECT_ID(N'dbo.ConfiguracionSistema', N'U') IS NULL
      BEGIN
        CREATE TABLE dbo.ConfiguracionSistema (
          clave VARCHAR(60) PRIMARY KEY,
          valor NVARCHAR(200) NOT NULL,
          actualizado_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
        );
      END
    `);

    const rows = await pool.request().query(`
      SELECT clave, valor FROM dbo.ConfiguracionSistema
      WHERE clave IN ('HORA_FIN_VISITAS', 'CIERRE_AUTOMATICO_ACTIVO', 'ULTIMA_FECHA_CIERRE_PERU')
    `);

    for (const r of rows.recordset) {
      if (r.clave === 'HORA_FIN_VISITAS' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.valor)) {
        configEnMemoria.hora_fin_visitas = r.valor;
      } else if (r.clave === 'CIERRE_AUTOMATICO_ACTIVO') {
        configEnMemoria.cierre_automatico_activo = r.valor === '1' || r.valor === 'true';
      } else if (r.clave === 'ULTIMA_FECHA_CIERRE_PERU') {
        configEnMemoria.ultima_fecha_cierre_peru = r.valor;
      }
    }
    tablaAsegurada = true;
  } catch {
    // Mantener configuración en memoria si no hay permisos DDL o BD temporalmente no disponible
  }
};

const guardarClaveConfig = async (clave: string, valor: string): Promise<void> => {
  try {
    const pool = await getPool();
    await pool
      .request()
      .input('clave', sql.VarChar(60), clave)
      .input('valor', sql.NVarChar(200), valor)
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.ConfiguracionSistema WHERE clave = @clave)
          UPDATE dbo.ConfiguracionSistema SET valor = @valor, actualizado_utc = SYSUTCDATETIME() WHERE clave = @clave;
        ELSE
          INSERT INTO dbo.ConfiguracionSistema (clave, valor) VALUES (@clave, @valor);
      `);
  } catch {
    // Continuar con estado en memoria
  }
};

/**
 * Devuelve la configuración vigente del horario límite de visitas establecida por el Administrador.
 */
export const obtenerHorarioVisitas = async (): Promise<ConfigHorarioVisitas> => {
  await asegurarTablaConfiguracion();
  const ahoraPeru = obtenerAhoraPeru();
  const limiteMin = parsearMinutosHm(configEnMemoria.hora_fin_visitas);

  return {
    hora_fin_visitas: configEnMemoria.hora_fin_visitas,
    cierre_automatico_activo: configEnMemoria.cierre_automatico_activo,
    hora_peru_actual: ahoraPeru.horaHm,
    fuera_de_horario: configEnMemoria.cierre_automatico_activo && ahoraPeru.minutosDelDia >= limiteMin,
    ultima_ejecucion_automatica: configEnMemoria.ultima_ejecucion_automatica
  };
};

/**
 * Permite exclusivamente al ADMINISTRADOR imponer o modificar el horario límite de visitas
 * y activar/desactivar el cierre automático.
 */
export const actualizarHorarioVisitas = async (dto: {
  hora_fin_visitas: string;
  cierre_automatico_activo: boolean;
}): Promise<ConfigHorarioVisitas> => {
  await asegurarTablaConfiguracion();

  configEnMemoria.hora_fin_visitas = dto.hora_fin_visitas;
  configEnMemoria.cierre_automatico_activo = dto.cierre_automatico_activo;
  // Si el administrador cambia la hora límite para hoy, permitir que se vuelva a evaluar hoy
  configEnMemoria.ultima_fecha_cierre_peru = '';

  await guardarClaveConfig('HORA_FIN_VISITAS', dto.hora_fin_visitas);
  await guardarClaveConfig('CIERRE_AUTOMATICO_ACTIVO', dto.cierre_automatico_activo ? '1' : '0');
  await guardarClaveConfig('ULTIMA_FECHA_CIERRE_PERU', '');

  emitirEventoTiempoReal('horario_actualizado', {
    hora_fin_visitas: dto.hora_fin_visitas,
    cierre_automatico_activo: dto.cierre_automatico_activo
  });

  // Evaluar de inmediato por si la nueva hora límite ya se cumplió
  if (dto.cierre_automatico_activo) {
    verificarYCerrarPorHorario().catch(() => {});
  }

  return obtenerHorarioVisitas();
};

/**
 * Cierra masivamente todas las visitas activas (de todo el hospital o de un módulo específico)
 * usando el procedimiento oficial dbo.usp_RegularizarAcceso con trazabilidad y auditoría.
 * Reservado exclusivamente para ADMINISTRADOR o para el planificador automático de horario límite.
 */
export const cerrarVisitasMasivo = async (opciones: {
  id_admin: number;
  motivo: string;
  sustento: string;
  id_area?: number;
  esAutomatico?: boolean;
}): Promise<{ cerradas: number; errores: number }> => {
  const pool = await getPool();
  const reqAbiertas = pool.request();

  let filtroArea = '';
  if (opciones.id_area) {
    reqAbiertas.input('id_area', sql.Int, opciones.id_area);
    filtroArea = ' AND id_area = @id_area';
  }

  const abiertasRes = await reqAbiertas.query(`
    SELECT id_acceso
    FROM dbo.RegistroAcceso
    WHERE salida_utc IS NULL AND anulado = 0
    ${filtroArea}
    ORDER BY id_acceso ASC
  `);

  const filas = abiertasRes.recordset || [];
  let cerradas = 0;
  let errores = 0;

  for (const fila of filas) {
    try {
      await pool
        .request()
        .input('IdUsuario', sql.Int, opciones.id_admin)
        .input('IdAcceso', sql.BigInt, fila.id_acceso)
        .input('Tipo', sql.VarChar(30), 'CERRAR_SALIDA_OMITIDA')
        .input('Motivo', sql.NVarChar(500), opciones.motivo)
        .input('Sustento', sql.NVarChar(200), opciones.sustento)
        .input('FechaDeclaradaUtc', sql.DateTime2(3), new Date())
        .input('ClaveSolicitud', sql.UniqueIdentifier, null)
        .execute('dbo.usp_RegularizarAcceso');
      cerradas++;
    } catch {
      errores++;
    }
  }

  if (cerradas > 0) {
    emitirEventoTiempoReal('cierre_masivo', {
      cerradas,
      id_area: opciones.id_area || null,
      automatico: !!opciones.esAutomatico
    });
  }

  return { cerradas, errores };
};

/**
 * Evalúa si se cumplió el horario límite de visitas en hora Perú (America/Lima)
 * y cierra automáticamente todas las visitas abiertas.
 */
export const verificarYCerrarPorHorario = async (): Promise<void> => {
  try {
    await asegurarTablaConfiguracion();
    if (!configEnMemoria.cierre_automatico_activo) return;

    const ahoraPeru = obtenerAhoraPeru();
    const limiteMin = parsearMinutosHm(configEnMemoria.hora_fin_visitas);

    if (ahoraPeru.minutosDelDia < limiteMin) return;

    const pool = await getPool();

    // Comprobar si hay visitas abiertas antes de hacer trabajo
    const countRes = await pool.request().query(`
      SELECT COUNT(*) AS abiertas
      FROM dbo.RegistroAcceso
      WHERE salida_utc IS NULL AND anulado = 0
    `);
    const abiertas = countRes.recordset[0]?.abiertas || 0;
    if (abiertas === 0) return;

    // Buscar una cuenta de ADMINISTRADOR activa para registrar la regularización auditable
    const adminRes = await pool.request().query(`
      SELECT TOP 1 u.id_usuario
      FROM dbo.Usuario AS u
      INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
      WHERE r.codigo = 'ADMINISTRADOR' AND u.activo = 1
      ORDER BY u.id_usuario ASC
    `);
    const idAdminSistema = adminRes.recordset[0]?.id_usuario;
    if (!idAdminSistema) return;

    const resultado = await cerrarVisitasMasivo({
      id_admin: idAdminSistema,
      motivo: `Cierre automático por cumplimiento del horario límite de visitas (${configEnMemoria.hora_fin_visitas} hora Perú).`,
      sustento: `Regla automática de horario límite ${ahoraPeru.fechaYmd} ${configEnMemoria.hora_fin_visitas}`,
      esAutomatico: true
    });

    if (resultado.cerradas > 0) {
      configEnMemoria.ultima_fecha_cierre_peru = ahoraPeru.fechaYmd;
      configEnMemoria.ultima_ejecucion_automatica = new Date().toISOString();
      await guardarClaveConfig('ULTIMA_FECHA_CIERRE_PERU', ahoraPeru.fechaYmd);
      console.log(
        `⏰ [Cierre Automático ${configEnMemoria.hora_fin_visitas}] Se cerraron automáticamente ${resultado.cerradas} visita(s) activa(s).`
      );
    }
  } catch (err) {
    console.warn('Aviso en planificador de cierre automático de visitas:', err);
  }
};

let intervaloPlanificador: ReturnType<typeof setInterval> | null = null;

/**
 * Inicia el verificador periódico cada 60 segundos (solo fuera de entorno de tests unitarios).
 */
export const iniciarPlanificadorCierreVisitas = (): void => {
  if (env.NODE_ENV === 'test' || intervaloPlanificador) return;
  asegurarTablaConfiguracion()
    .then(() => verificarYCerrarPorHorario())
    .catch(() => {});

  intervaloPlanificador = setInterval(() => {
    verificarYCerrarPorHorario().catch(() => {});
  }, 60 * 1000);
};
