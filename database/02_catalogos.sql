-- =============================================================================
-- Paso 02: Catálogos Oficiales, Permisos de Conexión, Usuarios y Datos Semilla (RezV2)
-- Configura:
--   1. Usuario SQL del Backend (usuario_app / 12345) con permisos en RezV2
--   2. Roles, Tipos de Documento, los 4 Módulos (Medicina, Pediatría, Obstetricia, Cirugía) y VISITA_HOSP
--   3. Credenciales por defecto (admin, supervisor1, vigilante1, vigilante2)
--   4. Turno activo de vigilante1 en Medicina, camas, pacientes y vínculos familiares
-- =============================================================================
USE RezV2;
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- 0. Asegurar Login y Usuario SQL 'usuario_app' (contraseña: 12345) para el Backend (.env)
BEGIN TRY
    IF SUSER_ID(N'usuario_app') IS NULL
    BEGIN
        EXEC(N'CREATE LOGIN [usuario_app] WITH PASSWORD = N''12345'', DEFAULT_DATABASE = [RezV2], CHECK_EXPIRATION = OFF, CHECK_POLICY = OFF;');
    END
    IF DATABASE_PRINCIPAL_ID(N'usuario_app') IS NULL
    BEGIN
        EXEC(N'CREATE USER [usuario_app] FOR LOGIN [usuario_app];');
    END
    ELSE
    BEGIN
        EXEC(N'ALTER USER [usuario_app] WITH LOGIN = [usuario_app];');
    END
    EXEC sp_addrolemember N'db_owner', N'usuario_app';
    PRINT N'Permisos de conexión SQL configurados para usuario_app en RezV2.';
END TRY
BEGIN CATCH
    PRINT N'Aviso: No se pudo configurar automáticamente el login usuario_app (requiere permisos de administrador de SQL Server).';
END CATCH;
GO

BEGIN TRY
    BEGIN TRANSACTION;

    -- 1. Roles del Sistema
    IF NOT EXISTS (SELECT 1 FROM dbo.Rol WHERE codigo = 'ADMINISTRADOR')
        INSERT INTO dbo.Rol (codigo, descripcion) VALUES ('ADMINISTRADOR', N'Configura y supervisa el sistema');
    IF NOT EXISTS (SELECT 1 FROM dbo.Rol WHERE codigo = 'VIGILANTE')
        INSERT INTO dbo.Rol (codigo, descripcion) VALUES ('VIGILANTE', N'Registra entradas y salidas en hospitalización');
    IF NOT EXISTS (SELECT 1 FROM dbo.Rol WHERE codigo = 'ESTADISTICA')
        INSERT INTO dbo.Rol (codigo, descripcion) VALUES ('ESTADISTICA', N'Consulta reportes agregados y aforos');

    -- 2. Tipos de Documento
    IF NOT EXISTS (SELECT 1 FROM dbo.TipoDocumento WHERE codigo = 'DNI')
        INSERT INTO dbo.TipoDocumento (codigo, descripcion, expresion_regular, activo) VALUES ('DNI', N'Documento Nacional de Identidad', '^[0-9]{8}$', 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.TipoDocumento WHERE codigo = 'CE')
        INSERT INTO dbo.TipoDocumento (codigo, descripcion, expresion_regular, activo) VALUES ('CE', N'Carné de Extranjería', '^[A-Za-z0-9]{9,12}$', 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.TipoDocumento WHERE codigo = 'PAS')
        INSERT INTO dbo.TipoDocumento (codigo, descripcion, expresion_regular, activo) VALUES ('PAS', N'Pasaporte', '^[A-Za-z0-9]{6,15}$', 1);

    -- 3. Los 4 Módulos / Áreas de Hospitalización Oficiales
    IF NOT EXISTS (SELECT 1 FROM dbo.AreaServicio WHERE nombre = N'Medicina')
        INSERT INTO dbo.AreaServicio (nombre, limite_visitantes, activo) VALUES (N'Medicina', 20, 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.AreaServicio WHERE nombre = N'Pediatría')
        INSERT INTO dbo.AreaServicio (nombre, limite_visitantes, activo) VALUES (N'Pediatría', 15, 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.AreaServicio WHERE nombre = N'Obstetricia')
        INSERT INTO dbo.AreaServicio (nombre, limite_visitantes, activo) VALUES (N'Obstetricia', 15, 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.AreaServicio WHERE nombre = N'Cirugía')
        INSERT INTO dbo.AreaServicio (nombre, limite_visitantes, activo) VALUES (N'Cirugía', 15, 1);

    UPDATE dbo.AreaServicio
    SET activo = 1
    WHERE nombre IN (N'Medicina', N'Pediatría', N'Obstetricia', N'Cirugía');

    -- 4. Único Motivo de Ingreso Activo: VISITA_HOSP
    IF NOT EXISTS (SELECT 1 FROM dbo.MotivoIngreso WHERE codigo = 'VISITA_HOSP')
        INSERT INTO dbo.MotivoIngreso (codigo, descripcion, requiere_hospitalizacion, activo)
        VALUES ('VISITA_HOSP', N'Visita a paciente hospitalizado', 1, 1);
    ELSE
        UPDATE dbo.MotivoIngreso
        SET requiere_hospitalizacion = 1, activo = 1
        WHERE codigo = 'VISITA_HOSP';

    -- 5. Usuarios / Credenciales del Sistema
    --    admin       / AdminRezola2026!
    --    supervisor1 / Supervisor2026!
    --    vigilante1  / Vigilante2026!
    --    vigilante2  / Vigilante2026!
    DECLARE @IdRolAdmin INT = (SELECT TOP 1 id_rol FROM dbo.Rol WHERE codigo IN ('ADMINISTRADOR', 'ADMIN'));
    DECLARE @IdRolSup   INT = COALESCE((SELECT TOP 1 id_rol FROM dbo.Rol WHERE codigo IN ('ESTADISTICA', 'SUPERVISOR')), @IdRolAdmin);
    DECLARE @IdRolVig   INT = (SELECT TOP 1 id_rol FROM dbo.Rol WHERE codigo = 'VIGILANTE');

    IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = 'admin')
        INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
        VALUES (@IdRolAdmin, 'admin', '$2a$10$Rnp1vtZ1fVlW0r9rem5kt.v1uasMRu8p2t0tATzOfor10GBqQmhCW', N'Carlos Alberto', N'Mendoza Ríos', 1);

    IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = 'supervisor1')
        INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
        VALUES (@IdRolSup, 'supervisor1', '$2a$10$YPhtZ17z8C0jL8xR2TJCQO6/YhvXgQir/I7gWDMW5eZWLYT0IdsTe', N'María Elena', N'Gutiérrez Vargas', 1);

    IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = 'vigilante1')
        INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
        VALUES (@IdRolVig, 'vigilante1', '$2a$10$By90Ij1XhzF5FErDD4GO0.mF23Php/3rlC1y95XPovKDUhUx3w6rG', N'Jorge Luis', N'Huamán Quispe', 1);

    IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE nombre_usuario = 'vigilante2')
        INSERT INTO dbo.Usuario (id_rol, nombre_usuario, password_hash, nombres, apellidos, activo)
        VALUES (@IdRolVig, 'vigilante2', '$2a$10$By90Ij1XhzF5FErDD4GO0.mF23Php/3rlC1y95XPovKDUhUx3w6rG', N'Pedro Pablo', N'Chávez Torres', 1);

    -- 6. Turno Operativo Vigente para vigilante1 en Medicina (válido por 30 días para pruebas inmediatas)
    DECLARE @IdAdmin INT = (SELECT TOP 1 id_usuario FROM dbo.Usuario WHERE nombre_usuario = 'admin');
    DECLARE @IdVig1  INT = (SELECT TOP 1 id_usuario FROM dbo.Usuario WHERE nombre_usuario = 'vigilante1');
    DECLARE @IdMedicina    INT = (SELECT TOP 1 id_area FROM dbo.AreaServicio WHERE nombre = N'Medicina');
    DECLARE @IdPediatria   INT = (SELECT TOP 1 id_area FROM dbo.AreaServicio WHERE nombre = N'Pediatría');
    DECLARE @IdObstetricia INT = (SELECT TOP 1 id_area FROM dbo.AreaServicio WHERE nombre = N'Obstetricia');
    DECLARE @IdCirugia     INT = (SELECT TOP 1 id_area FROM dbo.AreaServicio WHERE nombre = N'Cirugía');

    IF @IdVig1 IS NOT NULL AND @IdMedicina IS NOT NULL
    BEGIN
        IF NOT EXISTS (
            SELECT 1 FROM dbo.TurnoOperativo
            WHERE id_usuario = @IdVig1 AND cerrado = 0 AND fin_utc > SYSUTCDATETIME()
        )
        BEGIN
            UPDATE dbo.TurnoOperativo
            SET cerrado = 1, fecha_cierre_utc = SYSUTCDATETIME(), motivo_cierre = N'Recambio inicial de catálogo'
            WHERE cerrado = 0 AND (id_usuario = @IdVig1 OR id_area = @IdMedicina);

            INSERT INTO dbo.TurnoOperativo (id_usuario, id_area, id_punto, inicio_utc, fin_utc, cerrado)
            VALUES (@IdVig1, @IdMedicina, NULL, DATEADD(HOUR, -1, SYSUTCDATETIME()), DATEADD(DAY, 30, SYSUTCDATETIME()), 0);
        END
    END

    -- 7. Camas y Pacientes Hospitalizados de Prueba en los 4 Módulos
    IF NOT EXISTS (SELECT 1 FROM dbo.Cama WHERE id_area = @IdMedicina AND sala = N'Pabellón A' AND numero = 'C-204')
        INSERT INTO dbo.Cama (id_area, sala, numero, activo) VALUES (@IdMedicina, N'Pabellón A', 'C-204', 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.Cama WHERE id_area = @IdPediatria AND sala = N'Pabellón B' AND numero = 'C-305')
        INSERT INTO dbo.Cama (id_area, sala, numero, activo) VALUES (@IdPediatria, N'Pabellón B', 'C-305', 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.Cama WHERE id_area = @IdObstetricia AND sala = N'Sala Materna' AND numero = 'C-101')
        INSERT INTO dbo.Cama (id_area, sala, numero, activo) VALUES (@IdObstetricia, N'Sala Materna', 'C-101', 1);
    IF NOT EXISTS (SELECT 1 FROM dbo.Cama WHERE id_area = @IdCirugia AND sala = N'Quirófano Recuperación' AND numero = 'C-402')
        INSERT INTO dbo.Cama (id_area, sala, numero, activo) VALUES (@IdCirugia, N'Quirófano Recuperación', 'C-402', 1);

    IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '40112233')
        INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
        VALUES ('DNI', '40112233', N'Rosa María', N'Sánchez de la Cruz');
    IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '41223344')
        INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
        VALUES ('DNI', '41223344', N'Alberto', N'Gómez Pineda');
    IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '42334455')
        INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
        VALUES ('DNI', '42334455', N'Carmen Rosa', N'Vega Luján');
    IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '43445566')
        INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
        VALUES ('DNI', '43445566', N'Miguel Ángel', N'Rojas Paredes');
    IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '45892130')
        INSERT INTO dbo.Persona (tipo_documento, numero_documento, nombres, apellidos)
        VALUES ('DNI', '45892130', N'Juan Carlos', N'Pérez Gómez');

    DECLARE @IdRosa BIGINT   = (SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '40112233');
    DECLARE @IdAlberto BIGINT = (SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '41223344');
    DECLARE @IdCarmen BIGINT  = (SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '42334455');
    DECLARE @IdMiguel BIGINT  = (SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '43445566');
    DECLARE @IdJuan BIGINT    = (SELECT id_persona FROM dbo.Persona WHERE tipo_documento = 'DNI' AND numero_documento = '45892130');

    IF NOT EXISTS (SELECT 1 FROM dbo.Paciente WHERE id_persona = @IdRosa)
        INSERT INTO dbo.Paciente (id_persona, numero_historia) VALUES (@IdRosa, 'HC-2026-00101');
    IF NOT EXISTS (SELECT 1 FROM dbo.Paciente WHERE id_persona = @IdAlberto)
        INSERT INTO dbo.Paciente (id_persona, numero_historia) VALUES (@IdAlberto, 'HC-2026-00102');
    IF NOT EXISTS (SELECT 1 FROM dbo.Paciente WHERE id_persona = @IdCarmen)
        INSERT INTO dbo.Paciente (id_persona, numero_historia) VALUES (@IdCarmen, 'HC-2026-00103');
    IF NOT EXISTS (SELECT 1 FROM dbo.Paciente WHERE id_persona = @IdMiguel)
        INSERT INTO dbo.Paciente (id_persona, numero_historia) VALUES (@IdMiguel, 'HC-2026-00104');

    DECLARE @IdHosp BIGINT, @IdCama INT;

    IF NOT EXISTS (SELECT 1 FROM dbo.Hospitalizacion WHERE id_paciente = @IdRosa AND salida_utc IS NULL)
    BEGIN
        INSERT INTO dbo.Hospitalizacion (id_paciente, id_area_actual, limite_visitantes) VALUES (@IdRosa, @IdMedicina, 2);
        SET @IdHosp = SCOPE_IDENTITY();
        SELECT @IdCama = id_cama FROM dbo.Cama WHERE id_area = @IdMedicina AND sala = N'Pabellón A' AND numero = 'C-204';
        IF @IdCama IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.MovimientoCama WHERE id_cama = @IdCama AND hasta_utc IS NULL)
            INSERT INTO dbo.MovimientoCama (id_hospitalizacion, id_cama) VALUES (@IdHosp, @IdCama);
    END

    IF NOT EXISTS (SELECT 1 FROM dbo.Hospitalizacion WHERE id_paciente = @IdAlberto AND salida_utc IS NULL)
    BEGIN
        INSERT INTO dbo.Hospitalizacion (id_paciente, id_area_actual, limite_visitantes) VALUES (@IdAlberto, @IdPediatria, 2);
        SET @IdHosp = SCOPE_IDENTITY();
        SELECT @IdCama = id_cama FROM dbo.Cama WHERE id_area = @IdPediatria AND sala = N'Pabellón B' AND numero = 'C-305';
        IF @IdCama IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.MovimientoCama WHERE id_cama = @IdCama AND hasta_utc IS NULL)
            INSERT INTO dbo.MovimientoCama (id_hospitalizacion, id_cama) VALUES (@IdHosp, @IdCama);
    END

    IF NOT EXISTS (SELECT 1 FROM dbo.Hospitalizacion WHERE id_paciente = @IdCarmen AND salida_utc IS NULL)
    BEGIN
        INSERT INTO dbo.Hospitalizacion (id_paciente, id_area_actual, limite_visitantes) VALUES (@IdCarmen, @IdObstetricia, 2);
        SET @IdHosp = SCOPE_IDENTITY();
        SELECT @IdCama = id_cama FROM dbo.Cama WHERE id_area = @IdObstetricia AND sala = N'Sala Materna' AND numero = 'C-101';
        IF @IdCama IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.MovimientoCama WHERE id_cama = @IdCama AND hasta_utc IS NULL)
            INSERT INTO dbo.MovimientoCama (id_hospitalizacion, id_cama) VALUES (@IdHosp, @IdCama);
    END

    IF NOT EXISTS (SELECT 1 FROM dbo.Hospitalizacion WHERE id_paciente = @IdMiguel AND salida_utc IS NULL)
    BEGIN
        INSERT INTO dbo.Hospitalizacion (id_paciente, id_area_actual, limite_visitantes) VALUES (@IdMiguel, @IdCirugia, 2);
        SET @IdHosp = SCOPE_IDENTITY();
        SELECT @IdCama = id_cama FROM dbo.Cama WHERE id_area = @IdCirugia AND sala = N'Quirófano Recuperación' AND numero = 'C-402';
        IF @IdCama IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.MovimientoCama WHERE id_cama = @IdCama AND hasta_utc IS NULL)
            INSERT INTO dbo.MovimientoCama (id_hospitalizacion, id_cama) VALUES (@IdHosp, @IdCama);
    END

    IF @IdJuan IS NOT NULL AND @IdRosa IS NOT NULL AND @IdAdmin IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM dbo.VinculoFamiliar WHERE id_visitante = @IdJuan AND id_paciente = @IdRosa)
    BEGIN
        INSERT INTO dbo.VinculoFamiliar (id_visitante, id_paciente, parentesco, activo, id_usuario_registro, sustento)
        VALUES (@IdJuan, @IdRosa, N'Hijo', 1, @IdAdmin, N'Vínculo familiar inicial de prueba');
    END

    COMMIT TRANSACTION;
    PRINT N'Paso 02 completado: 4 Módulos, VISITA_HOSP, usuarios (admin, supervisor1, vigilante1, vigilante2), turno y pacientes listos.';
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO
