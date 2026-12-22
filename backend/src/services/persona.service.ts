import sql from 'mssql';
import { getPool } from '../config/db';
import { ActualizarPersonaDTO, CrearPersonaDTO, Persona, TipoDocumento } from '../types/persona';

/**
 * Busca una persona por tipo y número exacto de documento (RF B06).
 * Adicionalmente, comprueba si tiene un acceso actualmente abierto (sin salida_utc y anulado = 0)
 * y devuelve la versión actual de la ficha (ROWVERSION en hexadecimal).
 */
export const buscarPorDocumento = async (
  tipo_documento: TipoDocumento,
  numero_documento: string
): Promise<{ persona: Persona | null; tieneAccesoAbierto: boolean; idAccesoActivo?: number }> => {
  const pool = await getPool();

  const result = await pool
    .request()
    .input('tipo_documento', sql.VarChar(3), tipo_documento.toUpperCase())
    .input('numero_documento', sql.VarChar(15), numero_documento.trim())
    .query(`
      SELECT 
        p.id_persona,
        p.tipo_documento,
        p.numero_documento,
        p.nombres,
        p.apellidos,
        CONVERT(VARCHAR(18), p.version, 1) AS version_hex,
        (
          SELECT TOP 1 r.id_acceso
          FROM dbo.RegistroAcceso AS r
          WHERE r.id_persona = p.id_persona AND r.salida_utc IS NULL AND r.anulado = 0
        ) AS id_acceso_abierto
      FROM dbo.Persona AS p
      WHERE p.tipo_documento = @tipo_documento
        AND p.numero_documento = @numero_documento
    `);

  const row = result.recordset[0];
  if (!row) {
    return {
      persona: null,
      tieneAccesoAbierto: false
    };
  }

  const persona: Persona = {
    id_persona: Number(row.id_persona),
    tipo_documento: row.tipo_documento,
    numero_documento: row.numero_documento,
    nombres: row.nombres,
    apellidos: row.apellidos,
    version: row.version_hex
  };

  return {
    persona,
    tieneAccesoAbierto: !!row.id_acceso_abierto,
    idAccesoActivo: row.id_acceso_abierto ? Number(row.id_acceso_abierto) : undefined
  };
};

/**
 * Busca una persona por su identificador primario id_persona.
 */
export const buscarPorId = async (id_persona: number): Promise<Persona | null> => {
  const pool = await getPool();

  const result = await pool
    .request()
    .input('id_persona', sql.BigInt, id_persona)
    .query(`
      SELECT
        id_persona,
        tipo_documento,
        numero_documento,
        nombres,
        apellidos,
        CONVERT(VARCHAR(18), version, 1) AS version
      FROM dbo.Persona
      WHERE id_persona = @id_persona
    `);

  return result.recordset[0] || null;
};

/**
 * Registra una nueva persona en el sistema (RF B07).
 * Cumple con las restricciones de SQL Server:
 * - UQ_Persona_Documento (evita duplicados)
 * - CK_Persona_Tipo (DNI, CE, PAS)
 * - CK_Persona_DNI (exactamente 8 dígitos numéricos si es DNI)
 */
export const crearPersona = async (dto: CrearPersonaDTO): Promise<Persona> => {
  const pool = await getPool();

  const tipoNormalizado = dto.tipo_documento.toUpperCase() as TipoDocumento;
  const docNormalizado = dto.numero_documento.trim();
  const nombresNormalizados = dto.nombres.trim();
  const apellidosNormalizados = dto.apellidos.trim();

  try {
    const result = await pool
      .request()
      .input('tipo_documento', sql.VarChar(3), tipoNormalizado)
      .input('numero_documento', sql.VarChar(15), docNormalizado)
      .input('nombres', sql.NVarChar(100), nombresNormalizados)
      .input('apellidos', sql.NVarChar(100), apellidosNormalizados)
      .query(`
        INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
        OUTPUT
          INSERTED.id_persona,
          INSERTED.tipo_documento,
          INSERTED.numero_documento,
          INSERTED.nombres,
          INSERTED.apellidos,
          CONVERT(VARCHAR(18), INSERTED.version, 1) AS version
        VALUES (@tipo_documento, @numero_documento, @nombres, @apellidos)
      `);

    return result.recordset[0];
  } catch (error: any) {
    if (error.number === 2627 || error.number === 2601) {
      const conflictError: any = new Error(
        `Ya existe una persona registrada con ${tipoNormalizado} ${docNormalizado}.`
      );
      conflictError.statusCode = 409;
      throw conflictError;
    }

    if (error.number === 547) {
      const checkError: any = new Error(
        'El formato del documento no cumple las reglas del sistema (DNI requiere 8 dígitos numéricos).'
      );
      checkError.statusCode = 400;
      throw checkError;
    }

    throw error;
  }
};

/**
 * Actualiza los nombres y apellidos de una persona existente con control de versión (ROWVERSION)
 * y trazabilidad en dbo.Auditoria bajo el evento CORRECCION_PERSONA (RF B08).
 */
export const actualizarPersona = async (
  id_persona: number,
  dto: ActualizarPersonaDTO,
  id_usuario_actor?: number
): Promise<Persona> => {
  const pool = await getPool();

  // 1. Obtener estado previo y versión actual
  const previoRes = await pool
    .request()
    .input('id_persona', sql.BigInt, id_persona)
    .query(`
      SELECT
        id_persona,
        tipo_documento,
        numero_documento,
        nombres,
        apellidos,
        CONVERT(VARCHAR(18), version, 1) AS version_hex
      FROM dbo.Persona
      WHERE id_persona = @id_persona
    `);

  const previo = previoRes.recordset[0];
  if (!previo) {
    const notFoundError: any = new Error('Persona no encontrada.');
    notFoundError.statusCode = 404;
    throw notFoundError;
  }

  // 2. Verificar versión de concurrencia optimista si fue enviada por el cliente (RF B08)
  if (
    dto.version &&
    dto.version.trim() !== '' &&
    dto.version.trim().toLowerCase() !== String(previo.version_hex).toLowerCase()
  ) {
    const conflictError: any = new Error(
      'Conflicto de versión: La ficha de esta persona fue modificada por otro operador. Recargue los datos antes de guardar.'
    );
    conflictError.statusCode = 409;
    throw conflictError;
  }

  const nombresNuevos = dto.nombres.trim();
  const apellidosNuevos = dto.apellidos.trim();
  const motivoEfectivo = dto.motivo?.trim() || 'Corrección operativa de nombres/apellidos verificada con documento';

  const result = await pool
    .request()
    .input('id_persona', sql.BigInt, id_persona)
    .input('nombres', sql.NVarChar(100), nombresNuevos)
    .input('apellidos', sql.NVarChar(100), apellidosNuevos)
    .query(`
      UPDATE dbo.Persona
      SET nombres = @nombres,
          apellidos = @apellidos
      WHERE id_persona = @id_persona;

      SELECT
        id_persona,
        tipo_documento,
        numero_documento,
        nombres,
        apellidos,
        CONVERT(VARCHAR(18), version, 1) AS version
      FROM dbo.Persona
      WHERE id_persona = @id_persona;
    `);

  const actualizado = result.recordset[0];

  // 3. Registrar evento CORRECCION_PERSONA con valores previos y nuevos en dbo.Auditoria (RF B08)
  if (id_usuario_actor) {
    try {
      await pool
        .request()
        .input('id_usuario', sql.Int, id_usuario_actor)
        .input('motivo', sql.NVarChar(500), motivoEfectivo)
        .input(
          'valores_previos',
          sql.NVarChar(sql.MAX),
          `id_persona=${id_persona}; nombres=${previo.nombres}; apellidos=${previo.apellidos}`
        )
        .input(
          'valores_nuevos',
          sql.NVarChar(sql.MAX),
          `id_persona=${id_persona}; nombres=${nombresNuevos}; apellidos=${apellidosNuevos}`
        )
        .query(`
          INSERT INTO dbo.Auditoria (id_usuario, evento, fecha_utc, resultado, motivo, valores_previos, valores_nuevos)
          VALUES (@id_usuario, 'CORRECCION_PERSONA', SYSUTCDATETIME(), 'EXITO', @motivo, @valores_previos, @valores_nuevos)
        `);
    } catch {
      // Continuar si el esquema es anterior
    }
  }

  return actualizado;
};
