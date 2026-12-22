import sql from 'mssql';
import { getPool } from '../config/db';
import { CatalogosActivos } from '../types/catalogo';
import { mapearErrorSqlServer } from './acceso.service';

/**
 * Obtiene todos los catálogos activos (los 4 módulos de hospitalización, motivo VISITA_HOSP y puntos de referencia).
 */
export const obtenerCatalogosActivos = async (): Promise<CatalogosActivos> => {
  const pool = await getPool();

  const [puntosResult, areasResult, motivosResult] = await Promise.all([
    pool.request().query<any>(`
      SELECT id_punto, nombre, activo
      FROM dbo.PuntoAcceso
      WHERE activo = 1
      ORDER BY nombre ASC
    `),
    pool.request().query<any>(`
      SELECT id_area, nombre, limite_visitantes, activo
      FROM dbo.AreaServicio
      WHERE activo = 1
      ORDER BY id_area ASC
    `),
    pool.request().query<any>(`
      SELECT id_motivo, codigo, descripcion, requiere_hospitalizacion, activo
      FROM dbo.MotivoIngreso
      WHERE activo = 1
      ORDER BY id_motivo ASC
    `)
  ]);

  return {
    puntosAcceso: puntosResult.recordset,
    areasServicio: areasResult.recordset,
    motivosIngreso: motivosResult.recordset
  };
};

/**
 * Consulta la lista de internamientos activos usando la vista oficial dbo.vw_InternamientosVisita
 * (soporta pacientes con cama asignada y con cama pendiente en Medicina, Pediatría, Obstetricia y Cirugía).
 * Si el usuario es VIGILANTE, acota automáticamente al módulo de su turno vigente.
 */
export const obtenerHospitalizacionesActivas = async (
  id_usuario?: number,
  rol?: string,
  opciones?: { id_area?: number; todos?: boolean }
) => {
  const pool = await getPool();
  const request = pool.request();

  let filtroTurno = '';
  if (opciones?.id_area) {
    request.input('id_area_filtro', sql.Int, opciones.id_area);
    filtroTurno = ' AND v.id_area = @id_area_filtro ';
  } else if (!opciones?.todos && rol === 'VIGILANTE' && id_usuario) {
    request.input('id_usuario', sql.Int, id_usuario);
    filtroTurno = `
      AND EXISTS (
        SELECT 1 FROM dbo.TurnoOperativo AS t
        WHERE t.id_usuario = @id_usuario
          AND t.id_area = v.id_area
          AND t.cerrado = 0
          AND t.inicio_utc <= SYSUTCDATETIME()
          AND t.fin_utc > SYSUTCDATETIME()
      )
    `;
  }

  const result = await request.query(`
    SELECT 
      v.id_hospitalizacion,
      pa.numero_historia,
      p.id_persona AS id_persona_paciente,
      p.tipo_documento AS paciente_tipo_doc,
      p.numero_documento AS paciente_doc,
      p.nombres AS paciente_nombres,
      p.apellidos AS paciente_apellidos,
      v.id_area,
      a.nombre AS area_nombre,
      COALESCE(v.sala, N'Por asignar') AS sala,
      COALESCE(v.cama, 'Pendiente') AS cama_numero,
      v.limite_visitantes AS cupo_maximo,
      (
        SELECT COUNT(*)
        FROM dbo.RegistroAcceso AS r
        WHERE r.id_hospitalizacion = v.id_hospitalizacion 
          AND r.salida_utc IS NULL
          AND r.anulado = 0
      ) AS visitantes_actuales
    FROM dbo.vw_InternamientosVisita AS v
    INNER JOIN dbo.Paciente AS pa ON pa.id_persona = v.id_paciente
    INNER JOIN dbo.Persona AS p ON p.id_persona = pa.id_persona
    INNER JOIN dbo.AreaServicio AS a ON a.id_area = v.id_area
    WHERE 1=1
      ${filtroTurno}
    ORDER BY a.nombre, p.apellidos, p.nombres
  `);

  return result.recordset.map((row: any) => ({
    ...row,
    id_hospitalizacion: Number(row.id_hospitalizacion),
    id_persona_paciente: Number(row.id_persona_paciente),
    id_area: Number(row.id_area),
    visitantes_actuales: Number(row.visitantes_actuales || 0)
  }));
};

/**
 * Sugiere los pacientes internados en el módulo del vigilante que tienen un vínculo familiar
 * explícito registrado con el visitante (RF B25 - dbo.usp_SugerirFamiliares).
 */
export const sugerirPacientesPorVinculo = async (id_usuario: number, id_visitante: number) => {
  const pool = await getPool();

  try {
    const spRes = await pool
      .request()
      .input('IdUsuario', sql.Int, id_usuario)
      .input('IdVisitante', sql.BigInt, id_visitante)
      .execute('dbo.usp_SugerirFamiliares');

    const sugeridos = spRes.recordset || [];
    if (sugeridos.length === 0) return [];

    // Enriquecer con historia clínica y conteo de visitantes actuales
    const enriquecidos = await Promise.all(
      sugeridos.map(async (item: any) => {
        const extra = await pool
          .request()
          .input('id_hosp', sql.BigInt, item.id_hospitalizacion)
          .input('id_pac', sql.BigInt, item.id_paciente)
          .query(`
            SELECT 
              pa.numero_historia,
              pe.tipo_documento AS paciente_tipo_doc,
              pe.numero_documento AS paciente_doc,
              (
                SELECT COUNT(*) FROM dbo.RegistroAcceso AS r
                WHERE r.id_hospitalizacion = @id_hosp AND r.salida_utc IS NULL AND r.anulado = 0
              ) AS visitantes_actuales
            FROM dbo.Paciente AS pa
            INNER JOIN dbo.Persona AS pe ON pe.id_persona = pa.id_persona
            WHERE pa.id_persona = @id_pac
          `);
        const info = extra.recordset[0] || {};
        return {
          id_hospitalizacion: Number(item.id_hospitalizacion),
          numero_historia: info.numero_historia || 'HC-S/N',
          id_persona_paciente: Number(item.id_paciente),
          paciente_tipo_doc: info.paciente_tipo_doc || 'DNI',
          paciente_doc: info.paciente_doc || '',
          paciente_nombres: item.paciente_nombres,
          paciente_apellidos: item.paciente_apellidos,
          id_area: Number(item.id_area),
          area_nombre: item.area_nombre,
          sala: item.sala || 'Por asignar',
          cama_numero: item.cama || 'Pendiente',
          cupo_maximo: item.limite_visitantes,
          visitantes_actuales: info.visitantes_actuales || 0,
          parentesco: item.parentesco
        };
      })
    );

    return enriquecidos;
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Busca manualmente pacientes por nombre o apellido en el módulo asignado al vigilante
 * (RF B26 - dbo.usp_BuscarPacientes).
 */
export const buscarPacientesPorNombre = async (id_usuario: number, nombre: string) => {
  const pool = await getPool();

  try {
    const spRes = await pool
      .request()
      .input('IdUsuario', sql.Int, id_usuario)
      .input('Nombre', sql.NVarChar(120), nombre.trim())
      .execute('dbo.usp_BuscarPacientes');

    const encontrados = spRes.recordset || [];
    if (encontrados.length === 0) return [];

    const enriquecidos = await Promise.all(
      encontrados.map(async (item: any) => {
        const extra = await pool
          .request()
          .input('id_hosp', sql.BigInt, item.id_hospitalizacion)
          .input('id_pac', sql.BigInt, item.id_paciente)
          .query(`
            SELECT 
              pa.numero_historia,
              pe.tipo_documento AS paciente_tipo_doc,
              pe.numero_documento AS paciente_doc,
              (
                SELECT COUNT(*) FROM dbo.RegistroAcceso AS r
                WHERE r.id_hospitalizacion = @id_hosp AND r.salida_utc IS NULL AND r.anulado = 0
              ) AS visitantes_actuales
            FROM dbo.Paciente AS pa
            INNER JOIN dbo.Persona AS pe ON pe.id_persona = pa.id_persona
            WHERE pa.id_persona = @id_pac
          `);
        const info = extra.recordset[0] || {};
        return {
          id_hospitalizacion: Number(item.id_hospitalizacion),
          numero_historia: info.numero_historia || 'HC-S/N',
          id_persona_paciente: Number(item.id_paciente),
          paciente_tipo_doc: info.paciente_tipo_doc || 'DNI',
          paciente_doc: info.paciente_doc || '',
          paciente_nombres: item.paciente_nombres,
          paciente_apellidos: item.paciente_apellidos,
          id_area: Number(item.id_area),
          area_nombre: item.area_nombre,
          sala: item.sala || 'Por asignar',
          cama_numero: item.cama || 'Pendiente',
          cupo_maximo: item.limite_visitantes,
          visitantes_actuales: info.visitantes_actuales || 0
        };
      })
    );

    return enriquecidos;
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Lista los turnos operativos (activos y recientes) por módulo de hospitalización.
 */
export const listarTurnos = async () => {
  const pool = await getPool();
  const res = await pool.request().query(`
    SELECT TOP 50
      t.id_turno,
      t.id_usuario,
      u.nombre_usuario,
      u.nombres,
      u.apellidos,
      t.id_area,
      a.nombre AS nombre_area,
      t.inicio_utc,
      t.fin_utc,
      t.cerrado,
      t.motivo_cierre,
      CASE
        WHEN t.cerrado = 0 AND t.inicio_utc <= SYSUTCDATETIME() AND t.fin_utc > SYSUTCDATETIME() THEN 1
        ELSE 0
      END AS vigente_ahora
    FROM dbo.TurnoOperativo AS t
    INNER JOIN dbo.Usuario AS u ON u.id_usuario = t.id_usuario
    LEFT JOIN dbo.AreaServicio AS a ON a.id_area = t.id_area
    WHERE t.id_area IS NOT NULL
    ORDER BY vigente_ahora DESC, t.inicio_utc DESC
  `);

  return res.recordset.map((r) => ({
    ...r,
    inicio_utc: new Date(r.inicio_utc).toISOString(),
    fin_utc: new Date(r.fin_utc).toISOString(),
    vigente_ahora: !!r.vigente_ahora
  }));
};

/**
 * Asigna un vigilante a uno de los 4 módulos de hospitalización mediante dbo.usp_AsignarArea.
 * Si reemplazarExistente = true, cierra automáticamente cualquier turno previo superpuesto
 * de ese vigilante o de ese módulo para facilitar el relevo rápido.
 */
export const asignarTurnoModulo = async (
  id_admin: number,
  dto: {
    id_usuario: number;
    id_area: number;
    inicio_utc?: string;
    fin_utc?: string;
    reemplazar_existente?: boolean;
  }
) => {
  const pool = await getPool();

  const inicioDate = dto.inicio_utc ? new Date(dto.inicio_utc) : new Date(Date.now() - 60 * 1000);
  const finDate = dto.fin_utc
    ? new Date(dto.fin_utc)
    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  try {
    if (dto.reemplazar_existente !== false) {
      // Buscar turnos abiertos que se superpongan con este vigilante o este módulo y cerrarlos por relevo
      const superpuestos = await pool
        .request()
        .input('id_usuario', sql.Int, dto.id_usuario)
        .input('id_area', sql.Int, dto.id_area)
        .input('inicio', sql.DateTime2(3), inicioDate)
        .input('fin', sql.DateTime2(3), finDate)
        .query(`
          SELECT id_turno FROM dbo.TurnoOperativo
          WHERE cerrado = 0
            AND (id_usuario = @id_usuario OR id_area = @id_area)
            AND inicio_utc < @fin AND fin_utc > @inicio
        `);

      for (const t of superpuestos.recordset) {
        await pool
          .request()
          .input('IdAdministrador', sql.Int, id_admin)
          .input('IdTurno', sql.Int, t.id_turno)
          .input('Motivo', sql.NVarChar(200), 'Relevo administrativo de módulo')
          .execute('dbo.usp_CerrarTurno');
      }
    }

    const res = await pool
      .request()
      .input('IdAdministrador', sql.Int, id_admin)
      .input('IdUsuario', sql.Int, dto.id_usuario)
      .input('IdArea', sql.Int, dto.id_area)
      .input('InicioUtc', sql.DateTime2(3), inicioDate)
      .input('FinUtc', sql.DateTime2(3), finDate)
      .execute('dbo.usp_AsignarArea');

    return res.recordset[0];
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Cierra un turno operativo activo mediante dbo.usp_CerrarTurno.
 */
export const cerrarTurnoModulo = async (id_admin: number, id_turno: number, motivo: string) => {
  const pool = await getPool();
  try {
    const res = await pool
      .request()
      .input('IdAdministrador', sql.Int, id_admin)
      .input('IdTurno', sql.Int, id_turno)
      .input('Motivo', sql.NVarChar(200), motivo.trim())
      .execute('dbo.usp_CerrarTurno');
    return res.recordset[0];
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Registra o actualiza un vínculo familiar explícito entre visitante y paciente
 * mediante dbo.usp_GuardarVinculoFamiliar (RF B25).
 */
export const guardarVinculoFamiliar = async (
  id_admin: number,
  dto: {
    id_visitante: number;
    id_paciente: number;
    parentesco: string;
    sustento: string;
    activo?: boolean;
  }
) => {
  const pool = await getPool();
  try {
    const res = await pool
      .request()
      .input('IdAdministrador', sql.Int, id_admin)
      .input('IdVisitante', sql.BigInt, dto.id_visitante)
      .input('IdPaciente', sql.BigInt, dto.id_paciente)
      .input('Parentesco', sql.NVarChar(40), dto.parentesco.trim())
      .input('Sustento', sql.NVarChar(200), dto.sustento.trim())
      .input('Activo', sql.Bit, dto.activo !== false ? 1 : 0)
      .execute('dbo.usp_GuardarVinculoFamiliar');
    return res.recordset[0];
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Actualiza el límite de visitantes (entero positivo o NULL) y/o el estado activo
 * de uno de los 4 módulos de hospitalización (RF B09).
 * Impide inactivar un área que tenga visitas abiertas no anuladas.
 */
export const actualizarAreaServicio = async (
  id_area: number,
  dto: {
    limite_visitantes?: number | null;
    activo?: boolean;
  }
) => {
  const pool = await getPool();

  const areaRes = await pool
    .request()
    .input('id_area', sql.Int, id_area)
    .query('SELECT id_area, nombre, limite_visitantes, activo FROM dbo.AreaServicio WHERE id_area = @id_area');

  const actual = areaRes.recordset[0];
  if (!actual) {
    const error: any = new Error('El área de servicio indicada no existe.');
    error.statusCode = 404;
    throw error;
  }

  // Si se solicita desactivar el área, verificar que no tenga visitas actualmente abiertas (RF B09)
  if (dto.activo === false) {
    const abiertasRes = await pool
      .request()
      .input('id_area', sql.Int, id_area)
      .query(`
        SELECT COUNT(*) AS abiertas
        FROM dbo.RegistroAcceso
        WHERE id_area = @id_area AND salida_utc IS NULL AND anulado = 0
      `);

    const abiertas = abiertasRes.recordset[0]?.abiertas || 0;
    if (abiertas > 0) {
      const error: any = new Error(
        `No se puede desactivar el módulo "${actual.nombre}" porque aún tiene ${abiertas} visita(s) abierta(s).`
      );
      error.statusCode = 409;
      throw error;
    }
  }

  const nuevoLimite =
    dto.limite_visitantes !== undefined ? dto.limite_visitantes : actual.limite_visitantes;
  const nuevoActivo = dto.activo !== undefined ? (dto.activo ? 1 : 0) : actual.activo ? 1 : 0;

  const updateRes = await pool
    .request()
    .input('id_area', sql.Int, id_area)
    .input('limite_visitantes', sql.Int, nuevoLimite)
    .input('activo', sql.Bit, nuevoActivo)
    .query(`
      UPDATE dbo.AreaServicio
      SET limite_visitantes = @limite_visitantes,
          activo = @activo
      WHERE id_area = @id_area;

      SELECT id_area, nombre, limite_visitantes, activo
      FROM dbo.AreaServicio
      WHERE id_area = @id_area;
    `);

  return updateRes.recordset[0];
};
