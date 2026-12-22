import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import sql from 'mssql';
import { getPool } from '../config/db';
import { env } from '../config/env';
import { JwtPayload, TurnoActivoInfo } from '../types/auth';

export interface LoginResult {
  token: string;
  usuario: JwtPayload;
}

// Caché en memoria sincronizada con dbo.SesionOperador para validación síncrona e inmediata de revocación (RF B03 / RNF B03)
const tokensRevocados = new Set<string>();
const usuariosInhabilitados = new Set<number>();

// Control de intentos fallidos de login (RNF B05: limitación configurable de intentos de login)
const MAX_INTENTOS_LOGIN = 5;
const VENTANA_BLOQUEO_MS = 5 * 60 * 1000; // 5 minutos
const intentosFallidosLogin = new Map<string, { conteo: number; ultimoIntentoMs: number }>();

export const hashToken = (token: string): string => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

export const estaTokenRevocado = (token: string): boolean => {
  return tokensRevocados.has(hashToken(token));
};

export const estaUsuarioInhabilitado = (id_usuario: number): boolean => {
  return usuariosInhabilitados.has(id_usuario);
};

export const marcarUsuarioInhabilitado = (id_usuario: number, inhabilitado: boolean): void => {
  if (inhabilitado) {
    usuariosInhabilitados.add(id_usuario);
  } else {
    usuariosInhabilitados.delete(id_usuario);
  }
};

export const limpiarEstadoSeguridadTests = (): void => {
  tokensRevocados.clear();
  usuariosInhabilitados.clear();
  intentosFallidosLogin.clear();
};

/**
 * Obtiene el turno operativo vigente (módulo de hospitalización asignado) de un vigilante.
 */
export const obtenerTurnoVigente = async (id_usuario: number): Promise<TurnoActivoInfo | null> => {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .query(`
      SELECT TOP 1
        t.id_turno,
        t.id_area,
        a.nombre AS nombre_area,
        t.inicio_utc,
        t.fin_utc
      FROM dbo.TurnoOperativo AS t
      INNER JOIN dbo.AreaServicio AS a ON a.id_area = t.id_area
      WHERE t.id_usuario = @id_usuario
        AND t.cerrado = 0
        AND t.id_area IS NOT NULL
        AND t.inicio_utc <= SYSUTCDATETIME()
        AND t.fin_utc > SYSUTCDATETIME()
      ORDER BY t.inicio_utc DESC
    `);

  const row = res.recordset[0];
  if (!row) return null;

  return {
    id_turno: row.id_turno,
    id_area: row.id_area,
    nombre_area: row.nombre_area,
    inicio_utc: new Date(row.inicio_utc).toISOString(),
    fin_utc: new Date(row.fin_utc).toISOString()
  };
};

const verificarLimiteIntentosLogin = (claveUsuario: string): void => {
  const registro = intentosFallidosLogin.get(claveUsuario);
  if (!registro) return;

  const ahora = Date.now();
  if (ahora - registro.ultimoIntentoMs > VENTANA_BLOQUEO_MS) {
    intentosFallidosLogin.delete(claveUsuario);
    return;
  }

  if (registro.conteo >= MAX_INTENTOS_LOGIN) {
    const error: any = new Error(
      'Demasiados intentos fallidos de inicio de sesión. Por seguridad, espere unos minutos antes de volver a intentar.'
    );
    error.statusCode = 429;
    throw error;
  }
};

const registrarIntentoFallidoLogin = (claveUsuario: string): void => {
  const ahora = Date.now();
  const actual = intentosFallidosLogin.get(claveUsuario);
  if (!actual || ahora - actual.ultimoIntentoMs > VENTANA_BLOQUEO_MS) {
    intentosFallidosLogin.set(claveUsuario, { conteo: 1, ultimoIntentoMs: ahora });
  } else {
    intentosFallidosLogin.set(claveUsuario, { conteo: actual.conteo + 1, ultimoIntentoMs: ahora });
  }
};

/**
 * Autentica un usuario contra la base de datos SQL Server RezV2 (RF B01, RNF B03, RNF B05).
 * Verifica límite de intentos, existencia, estado activo, coincidencia de password_hash con bcrypt,
 * registra la sesión en dbo.SesionOperador y el evento LOGIN en dbo.Auditoria.
 */
export const login = async (nombre_usuario: string, password_plana: string): Promise<LoginResult> => {
  const claveRateLimit = nombre_usuario.trim().toLowerCase();
  verificarLimiteIntentosLogin(claveRateLimit);

  const pool = await getPool();

  const result = await pool
    .request()
    .input('nombre_usuario', sql.VarChar(50), nombre_usuario.trim())
    .query(`
      SELECT 
        u.id_usuario,
        u.nombre_usuario,
        u.password_hash,
        u.nombres,
        u.apellidos,
        u.activo,
        r.codigo AS rol
      FROM dbo.Usuario AS u
      INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
      WHERE u.nombre_usuario = @nombre_usuario
    `);

  const user = result.recordset[0];

  if (!user) {
    registrarIntentoFallidoLogin(claveRateLimit);
    const error: any = new Error('Credenciales incorrectas');
    error.statusCode = 401;
    throw error;
  }

  if (!user.activo) {
    const error: any = new Error('Usuario deshabilitado. Comuníquese con el administrador.');
    error.statusCode = 403;
    throw error;
  }

  const passwordValida = await bcrypt.compare(password_plana, user.password_hash);
  if (!passwordValida) {
    registrarIntentoFallidoLogin(claveRateLimit);
    const error: any = new Error('Credenciales incorrectas');
    error.statusCode = 401;
    throw error;
  }

  // Login exitoso: limpiar contador de intentos fallidos y caché de inhabilitación
  intentosFallidosLogin.delete(claveRateLimit);
  marcarUsuarioInhabilitado(user.id_usuario, false);

  const turnoActivo = user.rol === 'VIGILANTE' ? await obtenerTurnoVigente(user.id_usuario) : null;

  const payload: JwtPayload = {
    id_usuario: user.id_usuario,
    nombre_usuario: user.nombre_usuario,
    nombres: user.nombres,
    apellidos: user.apellidos,
    rol: user.rol,
    turno_activo: turnoActivo
  };

  const token = jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as any
  });

  // Persistir sesión en dbo.SesionOperador y auditar LOGIN en dbo.Auditoria
  const tokenHash = hashToken(token);
  const expiraDate = new Date(Date.now() + 8 * 60 * 60 * 1000);
  try {
    await pool
      .request()
      .input('id_usuario', sql.Int, user.id_usuario)
      .input('token_hash', sql.VarChar(64), tokenHash)
      .input('expiracion_utc', sql.DateTime2(3), expiraDate)
      .query(`
        IF OBJECT_ID(N'dbo.SesionOperador', N'U') IS NOT NULL
        BEGIN
          INSERT INTO dbo.SesionOperador (id_usuario, token_hash, creado_utc, ultimo_acceso_utc, expiracion_utc, revocado)
          VALUES (@id_usuario, @token_hash, SYSUTCDATETIME(), SYSUTCDATETIME(), @expiracion_utc, 0);
        END;

        INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado)
        VALUES (@id_usuario, 'LOGIN', SYSUTCDATETIME(), 'EXITO');
      `);
  } catch {
    // Continuar si el esquema es anterior
  }

  return {
    token,
    usuario: payload
  };
};

/**
 * Verifica en la base de datos que el usuario autenticado por JWT siga existiendo
 * y mantenga su cuenta activa (activo = 1), retornando sus datos y turno actualizados.
 */
export const obtenerPerfilActivo = async (id_usuario: number): Promise<JwtPayload> => {
  const pool = await getPool();

  const result = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .query(`
      SELECT 
        u.id_usuario,
        u.nombre_usuario,
        u.nombres,
        u.apellidos,
        u.activo,
        r.codigo AS rol
      FROM dbo.Usuario AS u
      INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
      WHERE u.id_usuario = @id_usuario
    `);

  const user = result.recordset[0];
  if (!user) {
    const error: any = new Error('El usuario de la sesión ya no existe.');
    error.statusCode = 401;
    throw error;
  }

  if (!user.activo) {
    marcarUsuarioInhabilitado(id_usuario, true);
    const error: any = new Error('Su cuenta ha sido deshabilitada por el administrador.');
    error.statusCode = 403;
    throw error;
  }

  const turnoActivo = user.rol === 'VIGILANTE' ? await obtenerTurnoVigente(user.id_usuario) : null;

  return {
    id_usuario: user.id_usuario,
    nombre_usuario: user.nombre_usuario,
    nombres: user.nombres,
    apellidos: user.apellidos,
    rol: user.rol,
    turno_activo: turnoActivo
  };
};

/**
 * Revoca la sesión en dbo.SesionOperador, invalida el token en memoria y registra LOGOUT en dbo.Auditoria (RF B03).
 */
export const logout = async (id_usuario: number, token?: string): Promise<void> => {
  const tokenHash = token ? hashToken(token) : null;
  if (tokenHash) {
    tokensRevocados.add(tokenHash);
  }

  try {
    const pool = await getPool();
    const request = pool.request().input('id_usuario', sql.Int, id_usuario);

    if (tokenHash) {
      request.input('token_hash', sql.VarChar(64), tokenHash);
      await request.query(`
        IF OBJECT_ID(N'dbo.SesionOperador', N'U') IS NOT NULL
        BEGIN
          UPDATE dbo.SesionOperador
          SET revocado = 1,
              fecha_revocacion_utc = SYSUTCDATETIME(),
              motivo_revocacion = 'LOGOUT'
          WHERE id_usuario = @id_usuario AND token_hash = @token_hash AND revocado = 0;
        END;

        INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado)
        VALUES (@id_usuario, 'LOGOUT', SYSUTCDATETIME(), 'EXITO');
      `);
    } else {
      await request.query(`
        INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado)
        VALUES (@id_usuario, 'LOGOUT', SYSUTCDATETIME(), 'EXITO');
      `);
    }
  } catch {
    // Ignorar error de auditoría si no aplica
  }
};

/**
 * Permite al operador autenticado cambiar su propia contraseña verificando la actual,
 * revocando sus sesiones anteriores y registrando PASSWORD_CHANGE en dbo.Auditoria (RF B05).
 */
export const cambiarPasswordPropia = async (
  id_usuario: number,
  password_actual: string,
  password_nueva: string,
  tokenActual?: string
): Promise<void> => {
  const pool = await getPool();

  const userRes = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .query(`
      SELECT id_usuario, password_hash, activo
      FROM dbo.Usuario
      WHERE id_usuario = @id_usuario
    `);

  const user = userRes.recordset[0];
  if (!user || !user.activo) {
    const error: any = new Error('Operador no encontrado o inactivo.');
    error.statusCode = 403;
    throw error;
  }

  const coincideActual = await bcrypt.compare(password_actual, user.password_hash);
  if (!coincideActual) {
    const error: any = new Error('La contraseña actual ingresada es incorrecta.');
    error.statusCode = 400;
    throw error;
  }

  if (password_actual === password_nueva) {
    const error: any = new Error('La nueva contraseña debe ser diferente a la contraseña actual.');
    error.statusCode = 400;
    throw error;
  }

  const nuevoHash = await bcrypt.hash(password_nueva, 10);

  // Obtener hashes de sesiones previas para revocarlas en memoria y en BD
  const sesionesRes = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .query(`
      IF OBJECT_ID(N'dbo.SesionOperador', N'U') IS NOT NULL
        SELECT token_hash FROM dbo.SesionOperador WHERE id_usuario = @id_usuario AND revocado = 0
      ELSE
        SELECT CAST(NULL AS VARCHAR(64)) AS token_hash WHERE 1 = 0
    `);

  for (const row of sesionesRes.recordset) {
    if (row.token_hash) tokensRevocados.add(row.token_hash);
  }
  if (tokenActual) {
    tokensRevocados.add(hashToken(tokenActual));
  }

  await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .input('password_hash', sql.VarChar(255), nuevoHash)
    .query(`
      UPDATE dbo.Usuario
      SET password_hash = @password_hash
      WHERE id_usuario = @id_usuario;

      IF OBJECT_ID(N'dbo.SesionOperador', N'U') IS NOT NULL
      BEGIN
        UPDATE dbo.SesionOperador
        SET revocado = 1,
            fecha_revocacion_utc = SYSUTCDATETIME(),
            motivo_revocacion = 'PASSWORD_CHANGE'
        WHERE id_usuario = @id_usuario AND revocado = 0;
      END;

      INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado, motivo)
      VALUES (@id_usuario, 'PASSWORD_CHANGE', SYSUTCDATETIME(), 'EXITO', N'Cambio de contraseña por el propio operador');
    `);
};
