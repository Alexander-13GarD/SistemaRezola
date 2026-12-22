import bcrypt from 'bcryptjs';
import sql from 'mssql';
import { getPool } from '../config/db';
import { marcarUsuarioInhabilitado } from './auth.service';

export interface NuevoUsuarioDTO {
  codigo_rol: 'ADMINISTRADOR' | 'VIGILANTE' | 'ESTADISTICA';
  nombre_usuario: string;
  password: string;
  nombres: string;
  apellidos: string;
}

/**
 * Registra un nuevo operador en el sistema (RF B04).
 * Solo puede ser ejecutado por un usuario con rol ADMINISTRADOR.
 * La contraseña se hashea con bcrypt (costo 10) y se registra CREACION_USUARIO en dbo.Auditoria.
 */
export const crearUsuario = async (dto: NuevoUsuarioDTO, id_admin_actor?: number) => {
  const pool = await getPool();

  // 1. Obtener id_rol correspondiente
  const rolResult = await pool
    .request()
    .input('codigo_rol', sql.VarChar(20), dto.codigo_rol)
    .query('SELECT id_rol FROM dbo.Rol WHERE codigo = @codigo_rol');

  const rol = rolResult.recordset[0];
  if (!rol) {
    const error: any = new Error(`El rol especificado (${dto.codigo_rol}) no existe.`);
    error.statusCode = 400;
    throw error;
  }

  // 2. Verificar que el nombre_usuario no esté tomado
  const checkUser = await pool
    .request()
    .input('nombre_usuario', sql.VarChar(50), dto.nombre_usuario.trim())
    .query('SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = @nombre_usuario');

  if (checkUser.recordset.length > 0) {
    const error: any = new Error('El nombre de usuario ya está en uso.');
    error.statusCode = 409;
    throw error;
  }

  // 3. Generar hash seguro de la contraseña
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(dto.password, salt);

  // 4. Insertar operador en la base de datos
  const insertResult = await pool
    .request()
    .input('id_rol', sql.Int, rol.id_rol)
    .input('nombre_usuario', sql.VarChar(50), dto.nombre_usuario.trim())
    .input('password_hash', sql.VarChar(255), passwordHash)
    .input('nombres', sql.NVarChar(100), dto.nombres.trim())
    .input('apellidos', sql.NVarChar(100), dto.apellidos.trim())
    .query(`
      INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
      OUTPUT INSERTED.id_usuario, INSERTED.nombre_usuario, INSERTED.nombres, INSERTED.apellidos, INSERTED.activo
      VALUES (@id_rol, @nombre_usuario, @password_hash, @nombres, @apellidos, 1)
    `);

  const creado = insertResult.recordset[0];

  // 5. Auditar CREACION_USUARIO
  if (id_admin_actor) {
    try {
      await pool
        .request()
        .input('id_admin', sql.Int, id_admin_actor)
        .input(
          'valores_nuevos',
          sql.NVarChar(sql.MAX),
          `id_usuario=${creado.id_usuario}; nombre_usuario=${creado.nombre_usuario}; rol=${dto.codigo_rol}`
        )
        .query(`
          INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado, motivo, valores_nuevos)
          VALUES (@id_admin, 'CREACION_USUARIO', SYSUTCDATETIME(), 'EXITO', N'Alta de nuevo operador', @valores_nuevos)
        `);
    } catch {
      // Continuar si el esquema es anterior
    }
  }

  return {
    ...creado,
    rol: dto.codigo_rol
  };
};

/**
 * Lista todos los operadores registrados con su rol y estado (sin exponer password_hash).
 */
export const listarUsuarios = async () => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT 
      u.id_usuario,
      u.nombre_usuario,
      u.nombres,
      u.apellidos,
      u.activo,
      r.codigo AS rol,
      r.descripcion AS descripcion_rol
    FROM dbo.Usuario AS u
    INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
    ORDER BY u.id_usuario ASC
  `);

  return result.recordset;
};

/**
 * Habilita o deshabilita un operador (RF B04).
 * Impide dejar el sistema sin administrador activo, revoca sesiones activas al deshabilitar
 * y registra ACTIVACION_USUARIO o DESACTIVACION_USUARIO en dbo.Auditoria.
 */
export const cambiarEstadoUsuario = async (
  id_usuario: number,
  activo: boolean,
  id_admin_actor?: number
) => {
  const pool = await getPool();

  // 1. Verificar existencia y rol actual del usuario objetivo
  const targetRes = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .query(`
      SELECT u.id_usuario, u.nombre_usuario, u.activo, r.codigo AS rol
      FROM dbo.Usuario AS u
      INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
      WHERE u.id_usuario = @id_usuario
    `);

  const target = targetRes.recordset[0];
  if (!target) {
    const error: any = new Error('Operador no encontrado.');
    error.statusCode = 404;
    throw error;
  }

  // 2. Si se intenta deshabilitar a un ADMINISTRADOR, verificar que quede al menos 1 administrador activo (RF B04)
  if (!activo && target.rol === 'ADMINISTRADOR') {
    const countAdminRes = await pool
      .request()
      .input('id_usuario', sql.Int, id_usuario)
      .query(`
        SELECT COUNT(*) AS otros_admins_activos
        FROM dbo.Usuario AS u
        INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
        WHERE r.codigo = 'ADMINISTRADOR'
          AND u.activo = 1
          AND u.id_usuario <> @id_usuario
      `);

    const otrosAdmins = countAdminRes.recordset[0]?.otros_admins_activos || 0;
    if (otrosAdmins < 1) {
      const error: any = new Error(
        'No se puede deshabilitar al último administrador activo del sistema.'
      );
      error.statusCode = 409;
      throw error;
    }
  }

  // 3. Actualizar estado, revocar sesiones si se desactiva y auditar cambio
  const eventoAuditoria = activo ? 'ACTIVACION_USUARIO' : 'DESACTIVACION_USUARIO';
  const result = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario)
    .input('activo', sql.Bit, activo ? 1 : 0)
    .query(`
      UPDATE dbo.Usuario
      SET activo = @activo
      WHERE id_usuario = @id_usuario;

      IF @activo = 0 AND OBJECT_ID(N'dbo.SesionOperador', N'U') IS NOT NULL
      BEGIN
        UPDATE dbo.SesionOperador
        SET revocado = 1,
            fecha_revocacion_utc = SYSUTCDATETIME(),
            motivo_revocacion = 'DESACTIVACION_USUARIO'
        WHERE id_usuario = @id_usuario AND revocado = 0;
      END;

      SELECT 
        u.id_usuario,
        u.nombre_usuario,
        u.nombres,
        u.apellidos,
        u.activo,
        r.codigo AS rol
      FROM dbo.Usuario AS u
      INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
      WHERE u.id_usuario = @id_usuario;
    `);

  marcarUsuarioInhabilitado(id_usuario, !activo);

  if (id_admin_actor) {
    try {
      await pool
        .request()
        .input('id_admin', sql.Int, id_admin_actor)
        .input('evento', sql.VarChar(30), eventoAuditoria)
        .input('valores_previos', sql.NVarChar(200), `id_usuario=${id_usuario}; activo=${target.activo ? 1 : 0}`)
        .input('valores_nuevos', sql.NVarChar(200), `id_usuario=${id_usuario}; activo=${activo ? 1 : 0}`)
        .query(`
          INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado, valores_previos, valores_nuevos)
          VALUES (@id_admin, @evento, SYSUTCDATETIME(), 'EXITO', @valores_previos, @valores_nuevos)
        `);
    } catch {
      // Continuar si el esquema es anterior
    }
  }

  return result.recordset[0];
};

/**
 * Restablece la contraseña de un operador mediante acción administrativa restringida (RF B05),
 * revocando todas sus sesiones previas y auditando PASSWORD_RESET.
 */
export const restablecerPasswordUsuario = async (
  id_usuario_objetivo: number,
  password_nueva: string,
  id_admin_actor: number,
  motivo?: string
) => {
  const pool = await getPool();

  const targetRes = await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario_objetivo)
    .query(`
      SELECT id_usuario, nombre_usuario, nombres, apellidos, activo
      FROM dbo.Usuario
      WHERE id_usuario = @id_usuario
    `);

  const target = targetRes.recordset[0];
  if (!target) {
    const error: any = new Error('Operador no encontrado.');
    error.statusCode = 404;
    throw error;
  }

  const nuevoHash = await bcrypt.hash(password_nueva, 10);

  await pool
    .request()
    .input('id_usuario', sql.Int, id_usuario_objetivo)
    .input('password_hash', sql.VarChar(255), nuevoHash)
    .input('id_admin', sql.Int, id_admin_actor)
    .input('motivo', sql.NVarChar(500), motivo?.trim() || 'Restablecimiento administrativo de contraseña')
    .input('valores_nuevos', sql.NVarChar(200), `id_usuario_objetivo=${id_usuario_objetivo}; nombre_usuario=${target.nombre_usuario}`)
    .query(`
      UPDATE dbo.Usuario
      SET password_hash = @password_hash
      WHERE id_usuario = @id_usuario;

      IF OBJECT_ID(N'dbo.SesionOperador', N'U') IS NOT NULL
      BEGIN
        UPDATE dbo.SesionOperador
        SET revocado = 1,
            fecha_revocacion_utc = SYSUTCDATETIME(),
            motivo_revocacion = 'PASSWORD_RESET'
        WHERE id_usuario = @id_usuario AND revocado = 0;
      END;

      INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado, motivo, valores_nuevos)
      VALUES (@id_admin, 'PASSWORD_RESET', SYSUTCDATETIME(), 'EXITO', @motivo, @valores_nuevos);
    `);

  return {
    id_usuario: target.id_usuario,
    nombre_usuario: target.nombre_usuario,
    nombres: target.nombres,
    apellidos: target.apellidos
  };
};
