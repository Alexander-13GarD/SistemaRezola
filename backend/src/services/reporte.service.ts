import sql from 'mssql';
import { getPool } from '../config/db';
import {
  AforoAreaItem,
  FiltroHistorialDTO,
  FiltroPresentesDTO,
  HistorialItem,
  ListaHistorialResponse,
  ListaPresentesResponse,
  PresenteItem,
  ReporteFiltroDTO,
  ReporteResumenResponse
} from '../types/reporte';
import { obtenerTurnoVigente } from './auth.service';

/**
 * Consulta la lista de visitantes que actualmente permanecen dentro de los módulos de hospitalización
 * (salida_utc IS NULL AND anulado = 0).
 */
export const listarPresentes = async (
  filtros: FiltroPresentesDTO,
  usuarioAutenticado?: { id_usuario: number; rol: string }
): Promise<ListaPresentesResponse> => {
  const pool = await getPool();

  const pagina = Math.max(1, filtros.pagina || 1);
  const limite = Math.min(100, Math.max(1, filtros.limite || 50));
  const offset = (pagina - 1) * limite;

  let whereClauses = 'WHERE r.salida_utc IS NULL AND r.anulado = 0';
  const request = pool.request();

  // Si es VIGILANTE y no pidió explícitamente todos los módulos ni un área específica, acotar a su módulo vigente
  let idAreaEfectiva = filtros.id_area;
  if (!idAreaEfectiva && !filtros.todos && usuarioAutenticado?.rol === 'VIGILANTE') {
    const turno = await obtenerTurnoVigente(usuarioAutenticado.id_usuario);
    if (turno?.id_area) {
      idAreaEfectiva = turno.id_area;
    }
  }

  if (idAreaEfectiva) {
    whereClauses += ' AND r.id_area = @id_area';
    request.input('id_area', sql.Int, idAreaEfectiva);
  }

  if (filtros.busqueda && filtros.busqueda.trim() !== '') {
    whereClauses += ' AND (p.numero_documento LIKE @busqueda OR p.nombres LIKE @busqueda OR p.apellidos LIKE @busqueda)';
    request.input('busqueda', sql.NVarChar(100), `%${filtros.busqueda.trim()}%`);
  }

  const countResult = await request.query(`
    SELECT COUNT(*) AS total
    FROM dbo.RegistroAcceso AS r
    INNER JOIN dbo.Persona AS p ON p.id_persona = r.id_persona
    ${whereClauses}
  `);

  const total = countResult.recordset[0]?.total || 0;
  const total_paginas = Math.ceil(total / limite);

  request.input('offset', sql.Int, offset);
  request.input('limite', sql.Int, limite);

  const dataResult = await request.query(`
    SELECT 
      r.id_acceso,
      r.id_persona,
      p.tipo_documento,
      p.numero_documento,
      p.nombres,
      p.apellidos,
      r.id_area,
      a.nombre AS area,
      m.descripcion AS motivo,
      COALESCE(pt.nombre, CONCAT(N'Módulo ', a.nombre)) AS punto_entrada,
      r.metodo_entrada,
      r.entrada_utc,
      DATEDIFF(MINUTE, r.entrada_utc, SYSUTCDATETIME()) AS minutos_dentro,
      DATEDIFF(SECOND, r.entrada_utc, SYSUTCDATETIME()) AS segundos_dentro,
      r.id_hospitalizacion,
      CASE 
        WHEN pac_p.id_persona IS NOT NULL THEN CONCAT(pac_p.nombres, ' ', pac_p.apellidos)
        ELSE NULL 
      END AS paciente_visitado
    FROM dbo.RegistroAcceso AS r
    INNER JOIN dbo.Persona AS p ON p.id_persona = r.id_persona
    INNER JOIN dbo.AreaServicio AS a ON a.id_area = r.id_area
    INNER JOIN dbo.MotivoIngreso AS m ON m.id_motivo = r.id_motivo
    LEFT JOIN dbo.PuntoAcceso AS pt ON pt.id_punto = r.id_punto_entrada
    LEFT JOIN dbo.Hospitalizacion AS h ON h.id_hospitalizacion = r.id_hospitalizacion
    LEFT JOIN dbo.Paciente AS pac ON pac.id_persona = h.id_paciente
    LEFT JOIN dbo.Persona AS pac_p ON pac_p.id_persona = pac.id_persona
    ${whereClauses}
    ORDER BY r.entrada_utc ASC
    OFFSET @offset ROWS FETCH NEXT @limite ROWS ONLY
  `);

  const data: PresenteItem[] = dataResult.recordset.map((row) => ({
    id_acceso: row.id_acceso,
    id_persona: row.id_persona,
    tipo_documento: row.tipo_documento,
    numero_documento: row.numero_documento,
    nombres: row.nombres,
    apellidos: row.apellidos,
    id_area: row.id_area,
    area: row.area,
    motivo: row.motivo,
    punto_entrada: row.punto_entrada,
    metodo_entrada: row.metodo_entrada,
    entrada_utc: new Date(row.entrada_utc).toISOString(),
    minutos_dentro: row.minutos_dentro,
    segundos_dentro: row.segundos_dentro,
    id_hospitalizacion: row.id_hospitalizacion,
    paciente_visitado: row.paciente_visitado
  }));

  return {
    total,
    pagina,
    limite,
    total_paginas,
    instante_consulta_utc: new Date().toISOString(),
    data
  };
};

/**
 * Consulta el aforo actual de los 4 módulos de hospitalización activos
 * (Medicina, Pediatría, Obstetricia y Cirugía).
 */
export const consultarAforo = async (): Promise<AforoAreaItem[]> => {
  const pool = await getPool();

  const result = await pool.request().query(`
    SELECT 
      a.id_area,
      a.nombre AS area,
      (
        SELECT COUNT(*)
        FROM dbo.vw_InternamientosVisita AS v
        WHERE v.id_area = a.id_area
      ) AS pacientes_internados,
      COUNT(r.id_acceso) AS visitantes_dentro,
      a.limite_visitantes
    FROM dbo.AreaServicio AS a
    LEFT JOIN dbo.RegistroAcceso AS r
      ON r.id_area = a.id_area AND r.salida_utc IS NULL AND r.anulado = 0
    WHERE a.activo = 1
    GROUP BY a.id_area, a.nombre, a.limite_visitantes
    ORDER BY a.id_area ASC
  `);

  return result.recordset.map((row) => {
    const pacientes = Number(row.pacientes_internados || 0);
    const dentro = Number(row.visitantes_dentro || 0);
    const limite = row.limite_visitantes;
    let porcentaje: number | null = null;
    let estado: 'DISPONIBLE' | 'ALERTA' | 'COMPLETO' | 'SIN_LIMITE' = 'SIN_LIMITE';

    if (limite !== null && limite > 0) {
      porcentaje = Math.round((dentro / limite) * 100);
      if (dentro >= limite) {
        estado = 'COMPLETO';
      } else if (dentro >= Math.floor(limite * 0.8)) {
        estado = 'ALERTA';
      } else {
        estado = 'DISPONIBLE';
      }
    }

    return {
      id_area: Number(row.id_area),
      area: row.area,
      pacientes_internados: pacientes,
      visitantes_dentro: dentro,
      limite_visitantes: limite,
      porcentaje_ocupacion: porcentaje,
      estado_aforo: estado
    };
  });
};

/**
 * Genera reportes estadísticos de accesos en un intervalo de fechas UTC.
 * Excluye visitas anuladas (anulado = 1) y calcula el promedio de permanencia
 * únicamente sobre visitas con hora de salida real conocida (salida_hora_conocida = 1).
 */
export const generarReporte = async (
  filtros: ReporteFiltroDTO
): Promise<ReporteResumenResponse> => {
  const pool = await getPool();

  const inicioDate = new Date(filtros.fecha_inicio);
  const finDate = new Date(filtros.fecha_fin);

  const request = pool.request();
  request.input('InicioUtc', sql.DateTime2(3), inicioDate);
  request.input('FinUtc', sql.DateTime2(3), finDate);

  let filtroArea = '';
  if (filtros.id_area) {
    filtroArea = ' AND r.id_area = @id_area';
    request.input('id_area', sql.Int, filtros.id_area);
  }

  // 1. Resumen de totales en el período (excluyendo anulados)
  const totalesResult = await request.query(`
    SELECT 
      COUNT(*) AS total_ingresos,
      SUM(CASE WHEN r.salida_utc IS NOT NULL THEN 1 ELSE 0 END) AS total_salidas_registradas,
      SUM(CASE WHEN r.salida_utc IS NULL THEN 1 ELSE 0 END) AS accesos_actualmente_abiertos
    FROM dbo.RegistroAcceso AS r
    WHERE r.entrada_utc >= @InicioUtc AND r.entrada_utc < @FinUtc
      AND r.anulado = 0
    ${filtroArea}
  `);

  const totales = totalesResult.recordset[0] || {
    total_ingresos: 0,
    total_salidas_registradas: 0,
    accesos_actualmente_abiertos: 0
  };

  // 2. Ingresos por fecha y hora UTC
  const ingresosHoraResult = await request.query(`
    SELECT 
      CONVERT(VARCHAR(10), r.entrada_utc, 120) AS fecha_utc,
      DATEPART(HOUR, r.entrada_utc) AS hora_utc,
      COUNT(*) AS ingresos
    FROM dbo.RegistroAcceso AS r
    WHERE r.entrada_utc >= @InicioUtc AND r.entrada_utc < @FinUtc
      AND r.anulado = 0
    ${filtroArea}
    GROUP BY CONVERT(VARCHAR(10), r.entrada_utc, 120), DATEPART(HOUR, r.entrada_utc)
    ORDER BY fecha_utc ASC, hora_utc ASC
  `);

  // 3. Flujo y promedio de tiempo por módulo (excluyendo cierres con hora desconocida)
  const areasResult = await request.query(`
    SELECT 
      a.id_area,
      a.nombre AS area,
      COUNT(r.id_acceso) AS ingresos,
      AVG(
        CASE 
          WHEN r.salida_utc IS NOT NULL AND r.salida_hora_conocida = 1
          THEN CONVERT(DECIMAL(18,2), DATEDIFF(SECOND, r.entrada_utc, r.salida_utc) / 60.0)
          ELSE NULL
        END
      ) AS promedio_minutos,
      AVG(
        CASE 
          WHEN r.salida_utc IS NOT NULL AND r.salida_hora_conocida = 1
          THEN CONVERT(DECIMAL(18,2), DATEDIFF(SECOND, r.entrada_utc, r.salida_utc))
          ELSE NULL
        END
      ) AS promedio_segundos
    FROM dbo.AreaServicio AS a
    LEFT JOIN dbo.RegistroAcceso AS r
      ON r.id_area = a.id_area
      AND r.entrada_utc >= @InicioUtc AND r.entrada_utc < @FinUtc
      AND r.anulado = 0
    WHERE a.activo = 1
      ${filtros.id_area ? 'AND a.id_area = @id_area' : ''}
    GROUP BY a.id_area, a.nombre
    ORDER BY ingresos DESC, a.id_area ASC
  `);

  return {
    periodo: {
      inicio_utc: inicioDate.toISOString(),
      fin_utc: finDate.toISOString()
    },
    totales: {
      total_ingresos: totales.total_ingresos || 0,
      total_salidas_registradas: totales.total_salidas_registradas || 0,
      accesos_actualmente_abiertos: totales.accesos_actualmente_abiertos || 0
    },
    ingresos_por_hora: ingresosHoraResult.recordset.map((r) => ({
      fecha_utc: r.fecha_utc,
      hora_utc: r.hora_utc,
      ingresos: r.ingresos
    })),
    estadisticas_por_area: areasResult.recordset.map((r) => ({
      id_area: r.id_area,
      area: r.area,
      ingresos: r.ingresos,
      promedio_minutos: r.promedio_minutos !== null ? parseFloat(r.promedio_minutos) : null,
      promedio_segundos: r.promedio_segundos !== null ? parseFloat(r.promedio_segundos) : null
    }))
  };
};

/**
 * Consulta el historial de accesos registrados en los módulos de hospitalización.
 */
export const listarHistorial = async (
  filtros: FiltroHistorialDTO,
  usuarioAutenticado?: { id_usuario: number; rol: string }
): Promise<ListaHistorialResponse> => {
  const pool = await getPool();

  const pagina = Math.max(1, filtros.pagina || 1);
  const limite = Math.min(100, Math.max(1, filtros.limite || 50));
  const offset = (pagina - 1) * limite;

  let whereClauses = 'WHERE 1=1';
  const request = pool.request();

  if (filtros.estado === 'DENTRO') {
    whereClauses += ' AND r.salida_utc IS NULL AND r.anulado = 0';
  } else if (filtros.estado === 'SALIO') {
    whereClauses += ' AND r.salida_utc IS NOT NULL AND r.anulado = 0';
  }

  let idAreaEfectiva = filtros.id_area;
  if (!idAreaEfectiva && usuarioAutenticado?.rol === 'VIGILANTE') {
    const turno = await obtenerTurnoVigente(usuarioAutenticado.id_usuario);
    if (turno?.id_area) {
      idAreaEfectiva = turno.id_area;
    }
  }

  if (idAreaEfectiva) {
    whereClauses += ' AND r.id_area = @id_area';
    request.input('id_area', sql.Int, idAreaEfectiva);
  }

  if (filtros.busqueda && filtros.busqueda.trim() !== '') {
    whereClauses += ' AND (p.numero_documento LIKE @busqueda OR p.nombres LIKE @busqueda OR p.apellidos LIKE @busqueda)';
    request.input('busqueda', sql.NVarChar(100), `%${filtros.busqueda.trim()}%`);
  }

  if (filtros.fecha_inicio) {
    whereClauses += ' AND r.entrada_utc >= @fecha_inicio';
    request.input('fecha_inicio', sql.DateTime2(3), new Date(filtros.fecha_inicio));
  }

  if (filtros.fecha_fin) {
    whereClauses += ' AND r.entrada_utc <= @fecha_fin';
    request.input('fecha_fin', sql.DateTime2(3), new Date(filtros.fecha_fin));
  }

  const countResult = await request.query(`
    SELECT COUNT(*) AS total
    FROM dbo.RegistroAcceso AS r
    INNER JOIN dbo.Persona AS p ON p.id_persona = r.id_persona
    ${whereClauses}
  `);

  const total = countResult.recordset[0]?.total || 0;
  const total_paginas = Math.ceil(total / limite);

  request.input('offset', sql.Int, offset);
  request.input('limite', sql.Int, limite);

  const dataResult = await request.query(`
    SELECT 
      r.id_acceso,
      r.id_persona,
      p.tipo_documento,
      p.numero_documento,
      p.nombres,
      p.apellidos,
      r.id_area,
      a.nombre AS area,
      m.descripcion AS motivo,
      COALESCE(pe.nombre, CONCAT(N'Módulo ', a.nombre)) AS punto_entrada,
      COALESCE(ps.nombre, CASE WHEN r.salida_utc IS NOT NULL THEN CONCAT(N'Módulo ', a.nombre) ELSE NULL END) AS punto_salida,
      r.metodo_entrada,
      r.entrada_utc,
      r.salida_utc,
      r.salida_hora_conocida,
      r.anulado,
      CASE 
        WHEN r.anulado = 1 THEN NULL
        WHEN r.salida_utc IS NOT NULL AND r.salida_hora_conocida = 0 THEN NULL
        WHEN r.salida_utc IS NOT NULL THEN DATEDIFF(MINUTE, r.entrada_utc, r.salida_utc)
        ELSE DATEDIFF(MINUTE, r.entrada_utc, SYSUTCDATETIME())
      END AS minutos_permanencia,
      CASE 
        WHEN r.anulado = 1 THEN NULL
        WHEN r.salida_utc IS NOT NULL AND r.salida_hora_conocida = 0 THEN NULL
        WHEN r.salida_utc IS NOT NULL THEN DATEDIFF(SECOND, r.entrada_utc, r.salida_utc)
        ELSE DATEDIFF(SECOND, r.entrada_utc, SYSUTCDATETIME())
      END AS segundos_permanencia,
      CASE 
        WHEN r.anulado = 1 THEN 'ANULADO'
        WHEN r.salida_utc IS NULL THEN 'DENTRO'
        ELSE 'SALIO'
      END AS estado,
      r.id_hospitalizacion,
      CASE 
        WHEN pac_p.id_persona IS NOT NULL THEN CONCAT(pac_p.nombres, ' ', pac_p.apellidos)
        ELSE NULL 
      END AS paciente_visitado,
      ue.nombre_usuario AS operador_entrada,
      us.nombre_usuario AS operador_salida
    FROM dbo.RegistroAcceso AS r
    INNER JOIN dbo.Persona AS p ON p.id_persona = r.id_persona
    INNER JOIN dbo.AreaServicio AS a ON a.id_area = r.id_area
    INNER JOIN dbo.MotivoIngreso AS m ON m.id_motivo = r.id_motivo
    LEFT JOIN dbo.PuntoAcceso AS pe ON pe.id_punto = r.id_punto_entrada
    LEFT JOIN dbo.PuntoAcceso AS ps ON ps.id_punto = r.id_punto_salida
    INNER JOIN dbo.Usuario AS ue ON ue.id_usuario = r.id_usuario_entrada
    LEFT JOIN dbo.Usuario AS us ON us.id_usuario = r.id_usuario_salida
    LEFT JOIN dbo.Hospitalizacion AS h ON h.id_hospitalizacion = r.id_hospitalizacion
    LEFT JOIN dbo.Paciente AS pac ON pac.id_persona = h.id_paciente
    LEFT JOIN dbo.Persona AS pac_p ON pac_p.id_persona = pac.id_persona
    ${whereClauses}
    ORDER BY r.entrada_utc DESC
    OFFSET @offset ROWS FETCH NEXT @limite ROWS ONLY
  `);

  const data: HistorialItem[] = dataResult.recordset.map((row) => ({
    id_acceso: row.id_acceso,
    id_persona: row.id_persona,
    tipo_documento: row.tipo_documento,
    numero_documento: row.numero_documento,
    nombres: row.nombres,
    apellidos: row.apellidos,
    id_area: row.id_area,
    area: row.area,
    motivo: row.motivo,
    punto_entrada: row.punto_entrada,
    punto_salida: row.punto_salida || null,
    metodo_entrada: row.metodo_entrada,
    entrada_utc: new Date(row.entrada_utc).toISOString(),
    salida_utc: row.salida_utc ? new Date(row.salida_utc).toISOString() : null,
    minutos_permanencia: row.minutos_permanencia,
    segundos_permanencia: row.segundos_permanencia,
    salida_hora_conocida: row.salida_hora_conocida !== undefined ? !!row.salida_hora_conocida : true,
    anulado: !!row.anulado,
    estado: row.estado,
    id_hospitalizacion: row.id_hospitalizacion,
    paciente_visitado: row.paciente_visitado,
    operador_entrada: row.operador_entrada || null,
    operador_salida: row.operador_salida || null
  }));

  return {
    total,
    pagina,
    limite,
    total_paginas,
    data
  };
};

/**
 * Consulta la bitácora de auditoría con filtros y paginación (RF B20 - Solo ADMINISTRADOR).
 */
export const listarAuditoria = async (filtros: {
  evento?: string;
  id_usuario?: number;
  id_acceso?: number;
  fecha_inicio?: string;
  fecha_fin?: string;
  pagina?: number;
  limite?: number;
}) => {
  const pool = await getPool();

  const pagina = Math.max(1, filtros.pagina || 1);
  const limite = Math.min(100, Math.max(1, filtros.limite || 50));
  const offset = (pagina - 1) * limite;

  let whereClauses = 'WHERE 1=1';
  const request = pool.request();

  if (filtros.evento && filtros.evento.trim() !== '') {
    whereClauses += ' AND a.evento = @evento';
    request.input('evento', sql.VarChar(30), filtros.evento.trim().toUpperCase());
  }

  if (filtros.id_usuario) {
    whereClauses += ' AND a.id_usuario = @id_usuario';
    request.input('id_usuario', sql.Int, filtros.id_usuario);
  }

  if (filtros.id_acceso) {
    whereClauses += ' AND a.id_acceso = @id_acceso';
    request.input('id_acceso', sql.BigInt, filtros.id_acceso);
  }

  if (filtros.fecha_inicio) {
    whereClauses += ' AND a.fecha_utc >= @fecha_inicio';
    request.input('fecha_inicio', sql.DateTime2(3), new Date(filtros.fecha_inicio));
  }

  if (filtros.fecha_fin) {
    whereClauses += ' AND a.fecha_utc <= @fecha_fin';
    request.input('fecha_fin', sql.DateTime2(3), new Date(filtros.fecha_fin));
  }

  const countRes = await request.query(`
    SELECT COUNT(*) AS total
    FROM dbo.Auditoria AS a
    ${whereClauses}
  `);

  const total = countRes.recordset[0]?.total || 0;
  const total_paginas = Math.ceil(total / limite);

  request.input('offset', sql.Int, offset);
  request.input('limite', sql.Int, limite);

  const dataRes = await request.query(`
    SELECT
      a.id_auditoria,
      a.id_usuario,
      u.nombre_usuario,
      CONCAT(u.nombres, ' ', u.apellidos) AS nombre_operador,
      r.codigo AS rol_operador,
      a.id_acceso,
      a.evento,
      a.fecha_utc,
      a.resultado,
      a.correlacion_id,
      a.motivo,
      a.valores_previos,
      a.valores_nuevos
    FROM dbo.Auditoria AS a
    INNER JOIN dbo.Usuario AS u ON u.id_usuario = a.id_usuario
    INNER JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
    ${whereClauses}
    ORDER BY a.fecha_utc DESC, a.id_auditoria DESC
    OFFSET @offset ROWS FETCH NEXT @limite ROWS ONLY
  `);

  return {
    total,
    pagina,
    limite,
    total_paginas,
    data: dataRes.recordset.map((row) => ({
      ...row,
      fecha_utc: new Date(row.fecha_utc).toISOString()
    }))
  };
};
