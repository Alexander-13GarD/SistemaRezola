import bcrypt from 'bcryptjs';
import sql from 'mssql';
import { connectDB } from '../config/db';

/**
 * Script de inicialización (Seed) para el Hospital Regional Rezola (Esquema RezV2 - Visitas a Hospitalización).
 * Configura:
 * - Los 4 Módulos / Áreas de Hospitalización: Medicina, Pediatría, Obstetricia y Cirugía
 * - Motivo único activo: VISITA_HOSP (Visita a paciente hospitalizado)
 * - Operadores: admin, estadistica y vigilante1..vigilante4
 * - Turnos operativos vigentes por módulo (dbo.TurnoOperativo vía dbo.usp_AsignarArea)
 * - Pacientes hospitalizados de prueba (con cama y con cama pendiente) y Vínculos Familiares (dbo.VinculoFamiliar)
 */
const RESET_PASSWORDS = process.argv.includes('--reset-passwords');

const runSeed = async () => {
  console.log('🌱 Iniciando configuración de los 4 Módulos de Hospitalización (RezV2)...');
  if (RESET_PASSWORDS) {
    console.log('⚠️  Modo --reset-passwords activo: se restablecerán las contraseñas de usuarios semilla.');
  }

  try {
    const pool = await connectDB();

    // 1. Roles
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.Rol WHERE codigo = 'ADMINISTRADOR')
        INSERT INTO dbo.Rol (codigo, descripcion) VALUES ('ADMINISTRADOR', N'Configura y supervisa el sistema');
      IF NOT EXISTS (SELECT 1 FROM dbo.Rol WHERE codigo = 'VIGILANTE')
        INSERT INTO dbo.Rol (codigo, descripcion) VALUES ('VIGILANTE', N'Registra entradas y salidas en hospitalización');
      IF NOT EXISTS (SELECT 1 FROM dbo.Rol WHERE codigo = 'ESTADISTICA')
        INSERT INTO dbo.Rol (codigo, descripcion) VALUES ('ESTADISTICA', N'Consulta reportes agregados y aforos');
    `);

    const rolesRes = await pool.request().query(`SELECT id_rol, codigo FROM dbo.Rol`);
    const rolAdmin = rolesRes.recordset.find((r) => r.codigo === 'ADMINISTRADOR')?.id_rol;
    const rolVigilante = rolesRes.recordset.find((r) => r.codigo === 'VIGILANTE')?.id_rol;
    const rolEstadistica = rolesRes.recordset.find((r) => r.codigo === 'ESTADISTICA')?.id_rol;

    // 2. Los 4 Módulos / Áreas de Hospitalización Oficiales
    const modulosHospitalizacion = [
      { nombre: 'Medicina', limite: 20 },
      { nombre: 'Pediatría', limite: 15 },
      { nombre: 'Obstetricia', limite: 15 },
      { nombre: 'Cirugía', limite: 15 },
    ];

    for (const m of modulosHospitalizacion) {
      await pool
        .request()
        .input('nombre', sql.NVarChar(100), m.nombre)
        .input('limite', sql.Int, m.limite)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.AreaServicio WHERE nombre = @nombre)
            INSERT INTO dbo.AreaServicio (nombre, limite_visitantes, activo)
            VALUES (@nombre, @limite, 1);
          ELSE
            UPDATE dbo.AreaServicio
            SET activo = 1,
                limite_visitantes = COALESCE(limite_visitantes, @limite)
            WHERE nombre = @nombre;
        `);
    }

    // Desactivar áreas antiguas fuera de los 4 módulos de hospitalización si no tienen visitas abiertas
    await pool.request().query(`
      UPDATE dbo.AreaServicio
      SET activo = 0
      WHERE nombre NOT IN (N'Medicina', N'Pediatría', N'Obstetricia', N'Cirugía')
        AND NOT EXISTS (
          SELECT 1 FROM dbo.RegistroAcceso AS r
          WHERE r.id_area = dbo.AreaServicio.id_area AND r.salida_utc IS NULL
        );
    `);

    // 3. Único Motivo Activo: VISITA_HOSP
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.MotivoIngreso WHERE codigo = 'VISITA_HOSP')
        INSERT INTO dbo.MotivoIngreso (codigo, descripcion, requiere_hospitalizacion, activo)
        VALUES ('VISITA_HOSP', N'Visita a paciente hospitalizado', 1, 1);
      ELSE
        UPDATE dbo.MotivoIngreso
        SET requiere_hospitalizacion = 1, activo = 1
        WHERE codigo = 'VISITA_HOSP';

      UPDATE dbo.MotivoIngreso
      SET activo = 0
      WHERE codigo <> 'VISITA_HOSP';
    `);

    // 4. Usuarios: Administrador y Estadística (idempotente: NO sobrescribe contraseñas existentes)
    const hashAdmin = await bcrypt.hash('AdminRezola2026!', 10);
    await pool
      .request()
      .input('id_rol', sql.Int, rolAdmin)
      .input('user', sql.VarChar(50), 'admin')
      .input('hash', sql.VarChar(255), hashAdmin)
      .input('nombres', sql.NVarChar(100), 'Administrador')
      .input('apellidos', sql.NVarChar(100), 'General')
      .input('reset', sql.Bit, RESET_PASSWORDS ? 1 : 0)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = @user)
          INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
          VALUES (@id_rol, @user, @hash, @nombres, @apellidos, 1);
        ELSE IF @reset = 1
          UPDATE dbo.Usuario SET password_hash = @hash, activo = 1, id_rol = @id_rol WHERE nombre_usuario = @user;
      `);

    const hashEstadistica = await bcrypt.hash('Estadistica2026!', 10);
    await pool
      .request()
      .input('id_rol', sql.Int, rolEstadistica)
      .input('user', sql.VarChar(50), 'estadistica')
      .input('hash', sql.VarChar(255), hashEstadistica)
      .input('nombres', sql.NVarChar(100), 'Supervisión')
      .input('apellidos', sql.NVarChar(100), 'Estadística')
      .input('reset', sql.Bit, RESET_PASSWORDS ? 1 : 0)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = @user)
          INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
          VALUES (@id_rol, @user, @hash, @nombres, @apellidos, 1);
        ELSE IF @reset = 1
          UPDATE dbo.Usuario SET password_hash = @hash, activo = 1, id_rol = @id_rol WHERE nombre_usuario = @user;
      `);

    // 5. Los 4 Vigilantes asignados a los 4 Módulos de Hospitalización
    const vigilantes = [
      { user: 'vigilante1', nombres: 'Carlos', apellidos: 'Ramírez Soto', area: 'Medicina' },
      { user: 'vigilante2', nombres: 'Juan', apellidos: 'López Mendoza', area: 'Pediatría' },
      { user: 'vigilante3', nombres: 'Marco', apellidos: 'García Pérez', area: 'Obstetricia' },
      { user: 'vigilante4', nombres: 'Víctor', apellidos: 'Hernández Díaz', area: 'Cirugía' },
    ];

    const hashVigilante = await bcrypt.hash('Vigilante2026!', 10);

    for (const v of vigilantes) {
      await pool
        .request()
        .input('id_rol', sql.Int, rolVigilante)
        .input('user', sql.VarChar(50), v.user)
        .input('hash', sql.VarChar(255), hashVigilante)
        .input('nombres', sql.NVarChar(100), v.nombres)
        .input('apellidos', sql.NVarChar(100), v.apellidos)
        .input('reset', sql.Bit, RESET_PASSWORDS ? 1 : 0)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = @user)
            INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
            VALUES (@id_rol, @user, @hash, @nombres, @apellidos, 1);
          ELSE IF @reset = 1
            UPDATE dbo.Usuario
            SET password_hash = @hash, nombres = @nombres, apellidos = @apellidos, activo = 1, id_rol = @id_rol
            WHERE nombre_usuario = @user;
        `);
    }

    // Obtener ID del admin y mapa de áreas
    const adminRow = await pool.request().query(`SELECT id_usuario FROM dbo.Usuario WHERE nombre_usuario = 'admin'`);
    const idAdmin = adminRow.recordset[0].id_usuario;

    const areasRows = await pool.request().query(`
      SELECT id_area, nombre FROM dbo.AreaServicio
      WHERE nombre IN (N'Medicina', N'Pediatría', N'Obstetricia', N'Cirugía')
    `);
    const mapaAreas: Record<string, number> = {};
    for (const row of areasRows.recordset) {
      mapaAreas[row.nombre] = row.id_area;
    }

    // 6. Asignar Turno Operativo Vigente a cada Vigilante en su Módulo (si no tiene turno activo)
    const inicioUtc = new Date(Date.now() - 60 * 60 * 1000); // Hace 1 hora
    const finUtc = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // Por 30 días para operación continua

    for (const v of vigilantes) {
      const uRes = await pool
        .request()
        .input('user', sql.VarChar(50), v.user)
        .query(`SELECT id_usuario FROM dbo.Usuario WHERE nombre_usuario = @user`);
      const idVig = uRes.recordset[0]?.id_usuario;
      const idArea = mapaAreas[v.area];

      if (idVig && idArea) {
        // Verificar si ya tiene turno abierto vigente en ese módulo
        const turnoExistente = await pool
          .request()
          .input('id_usuario', sql.Int, idVig)
          .query(`
            SELECT id_turno, id_area FROM dbo.TurnoOperativo
            WHERE id_usuario = @id_usuario AND cerrado = 0 AND fin_utc > SYSUTCDATETIME()
          `);

        if (turnoExistente.recordset.length === 0) {
          try {
            await pool
              .request()
              .input('IdAdministrador', sql.Int, idAdmin)
              .input('IdUsuario', sql.Int, idVig)
              .input('IdArea', sql.Int, idArea)
              .input('InicioUtc', sql.DateTime2(3), inicioUtc)
              .input('FinUtc', sql.DateTime2(3), finUtc)
              .execute('dbo.usp_AsignarArea');
          } catch (errTurno: any) {
            console.warn(`Aviso asignando turno a ${v.user}:`, errTurno.message);
          }
        }
      }
    }

    // 7. Crear Pacientes Hospitalizados y Vínculos Familiares de demostración en los 4 Módulos
    const pacientesDemo = [
      {
        dni: '15482910',
        nombres: 'Rosa María',
        apellidos: 'Sánchez de Quispe',
        historia: 'HC-2026-0101',
        area: 'Medicina',
        sala: 'Sala A',
        cama: 'M-101',
        cupo: 2,
      },
      {
        dni: '15904321',
        nombres: 'Jorge Luis',
        apellidos: 'Mendoza Prado',
        historia: 'HC-2026-0102',
        area: 'Medicina',
        sala: null, // Cama pendiente (usa id_area_actual)
        cama: null,
        cupo: 1,
      },
      {
        dni: '78451230',
        nombres: 'Mateo Valentín',
        apellidos: 'Rojas Huamán',
        historia: 'HC-2026-0201',
        area: 'Pediatría',
        sala: 'Sala Pediatría 1',
        cama: 'P-201',
        cupo: 2,
      },
      {
        dni: '44819203',
        nombres: 'Lucía Fernanda',
        apellidos: 'Castillo Vega',
        historia: 'HC-2026-0301',
        area: 'Obstetricia',
        sala: 'Sala Maternidad',
        cama: 'O-301',
        cupo: 2,
      },
      {
        dni: '21893405',
        nombres: 'Roberto Carlos',
        apellidos: 'Vargas Lévano',
        historia: 'HC-2026-0401',
        area: 'Cirugía',
        sala: 'Sala Post-Op',
        cama: 'C-401',
        cupo: 1,
      },
      {
        dni: '15423689',
        nombres: 'MANUEL ANTONIO',
        apellidos: 'GARCIA RAMIREZ',
        historia: 'HC-2026-0201A',
        area: 'Medicina',
        sala: 'Pabellón A',
        cama: 'C-201',
        cupo: 2,
      },
      {
        dni: '21876543',
        nombres: 'ELENA VICTORIA',
        apellidos: 'DOLORIER HUAMAN',
        historia: 'HC-2026-0203A',
        area: 'Medicina',
        sala: null,
        cama: null,
        cupo: 1,
      },
      {
        dni: '90123456',
        nombres: 'MATEO NICOLAS',
        apellidos: 'GARCIA DOLORIER',
        historia: 'HC-2026-0202A',
        area: 'Pediatría',
        sala: 'Pabellón B',
        cama: 'C-301',
        cupo: 2,
      },
    ];

    const idsPacientes: Record<string, number> = {};

    for (const p of pacientesDemo) {
      const idArea = mapaAreas[p.area];
      if (!idArea) continue;

      // Asegurar Persona
      const perRes = await pool
        .request()
        .input('dni', sql.VarChar(15), p.dni)
        .input('nombres', sql.NVarChar(100), p.nombres)
        .input('apellidos', sql.NVarChar(100), p.apellidos)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = @dni)
            INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
            VALUES ('DNI', @dni, @nombres, @apellidos);
          SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = @dni;
        `);
      const idPersona = perRes.recordset[0].id_persona;
      idsPacientes[p.dni] = idPersona;

      // Asegurar Paciente
      await pool
        .request()
        .input('id_persona', sql.BigInt, idPersona)
        .input('historia', sql.VarChar(30), p.historia)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.Paciente WHERE id_persona = @id_persona)
            INSERT INTO dbo.Paciente (id_persona, numero_historia)
            VALUES (@id_persona, @historia);
        `);

      // Asegurar Hospitalización activa
      const hospRes = await pool
        .request()
        .input('id_paciente', sql.BigInt, idPersona)
        .input('id_area', sql.Int, idArea)
        .input('cupo', sql.Int, p.cupo)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.Hospitalizacion WHERE id_paciente = @id_paciente AND salida_utc IS NULL)
            INSERT INTO dbo.Hospitalizacion (id_paciente, id_area_actual, limite_visitantes)
            VALUES (@id_paciente, @id_area, @cupo);
          SELECT id_hospitalizacion FROM dbo.Hospitalizacion WHERE id_paciente = @id_paciente AND salida_utc IS NULL;
        `);
      const idHosp = hospRes.recordset[0].id_hospitalizacion;

      // Si tiene cama física asignada, asegurar Cama y MovimientoCama
      if (p.sala && p.cama) {
        const camaRes = await pool
          .request()
          .input('id_area', sql.Int, idArea)
          .input('sala', sql.NVarChar(50), p.sala)
          .input('numero', sql.VarChar(15), p.cama)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM dbo.Cama WHERE id_area = @id_area AND sala = @sala AND numero = @numero)
              INSERT INTO dbo.Cama (id_area, sala, numero, activo)
              VALUES (@id_area, @sala, @numero, 1);
            SELECT id_cama FROM dbo.Cama WHERE id_area = @id_area AND sala = @sala AND numero = @numero;
          `);
        const idCama = camaRes.recordset[0].id_cama;

        await pool
          .request()
          .input('id_hosp', sql.BigInt, idHosp)
          .input('id_cama', sql.Int, idCama)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM dbo.MovimientoCama WHERE id_hospitalizacion = @id_hosp AND hasta_utc IS NULL)
              INSERT INTO dbo.MovimientoCama (id_hospitalizacion, id_cama)
              VALUES (@id_hosp, @id_cama);
          `);
      }
    }

    // Crear un visitante de demostración con Vínculos Familiares registrados
    const visRes = await pool
      .request()
      .input('dni', sql.VarChar(15), '72530683')
      .input('nombres', sql.NVarChar(100), 'Luis Alberto')
      .input('apellidos', sql.NVarChar(100), 'Quispe Sánchez')
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = @dni)
          INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
          VALUES ('DNI', @dni, @nombres, @apellidos);
        SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = @dni;
      `);
    const idVisitanteDemo = visRes.recordset[0].id_persona;

    if (idVisitanteDemo && idsPacientes['15482910']) {
      try {
        await pool
          .request()
          .input('IdAdministrador', sql.Int, idAdmin)
          .input('IdVisitante', sql.BigInt, idVisitanteDemo)
          .input('IdPaciente', sql.BigInt, idsPacientes['15482910'])
          .input('Parentesco', sql.NVarChar(40), 'Hijo')
          .input('Sustento', sql.NVarChar(200), 'DNI y declaración verificada en admisión')
          .input('Activo', sql.Bit, 1)
          .execute('dbo.usp_GuardarVinculoFamiliar');
      } catch {}
    }

    // Registrar a ALEXANDER SAUL GARCIA DOLORIER (DNI 74237354) como Visitante con Vínculos Familiares
    const alexRes = await pool
      .request()
      .input('dni', sql.VarChar(15), '74237354')
      .input('nombres', sql.NVarChar(100), 'ALEXANDER SAUL')
      .input('apellidos', sql.NVarChar(100), 'GARCIA DOLORIER')
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = @dni)
          INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
          VALUES ('DNI', @dni, @nombres, @apellidos);
        ELSE
          UPDATE dbo.Persona SET nombres = @nombres, apellidos = @apellidos
          WHERE tipo_documento = 'DNI' AND numero_documento = @dni;
        SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = @dni;
      `);
    const idAlexander = alexRes.recordset[0]?.id_persona;

    const vinculosAlexander = [
      { dniPac: '15423689', parentesco: 'Hijo' },
      { dniPac: '21876543', parentesco: 'Sobrino' },
      { dniPac: '90123456', parentesco: 'Hermano' },
    ];

    if (idAlexander) {
      for (const vinc of vinculosAlexander) {
        const idPac = idsPacientes[vinc.dniPac];
        if (!idPac) continue;
        try {
          await pool
            .request()
            .input('IdAdministrador', sql.Int, idAdmin)
            .input('IdVisitante', sql.BigInt, idAlexander)
            .input('IdPaciente', sql.BigInt, idPac)
            .input('Parentesco', sql.NVarChar(40), vinc.parentesco)
            .input('Sustento', sql.NVarChar(200), 'Verificación de DNI en Admisión Rezola')
            .input('Activo', sql.Bit, 1)
            .execute('dbo.usp_GuardarVinculoFamiliar');
        } catch {}
      }
    }

    console.log('====================================================');
    console.log('✅ SEED REZV2 (4 MÓDULOS DE HOSPITALIZACIÓN) COMPLETADO:');
    console.log('   - Módulos activos: Medicina, Pediatría, Obstetricia y Cirugía');
    console.log('   - vigilante1 (Medicina)    / Vigilante2026!');
    console.log('   - vigilante2 (Pediatría)   / Vigilante2026!');
    console.log('   - vigilante3 (Obstetricia) / Vigilante2026!');
    console.log('   - vigilante4 (Cirugía)     / Vigilante2026!');
    console.log('   - admin                    / AdminRezola2026!');
    console.log('   - estadistica              / Estadistica2026!');
    console.log('====================================================');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error ejecutando el seed:', error);
    process.exit(1);
  }
};

runSeed();
