-- =============================================================================
-- Paso 03: Procedimientos Almacenados Completos de RezV2 (8 Procedimientos)
-- =============================================================================
USE RezV2;
GO
-- Entrada, salida y regularización de visitas en el esquema RezV2.
-- Ejecutar después de 01_base_y_tablas.sql y 02_catalogos.sql.
-- Los parámetros antiguos se conservan. Área, motivo y punto se pueden omitir.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'dbo.usp_RegistrarEntrada', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_RegistrarEntrada AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_RegistrarEntrada
    @IdPersona BIGINT,
    @IdArea INT = NULL,
    @IdMotivo INT = NULL,
    @IdPunto INT = NULL,
    @IdUsuario INT,
    @Metodo VARCHAR(10),
    @IdHospitalizacion BIGINT = NULL,
    @ClaveSolicitud UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    SET ANSI_PADDING ON;
    SET ANSI_WARNINGS ON;
    SET ARITHABORT ON;
    SET CONCAT_NULL_YIELDS_NULL ON;
    SET NUMERIC_ROUNDABORT OFF;

    DECLARE @Ahora DATETIME2(3), @Bloqueo INT, @IdAcceso BIGINT,
            @AreaTurno INT, @NumeroTurnos INT, @AreaPaciente INT,
            @Paciente BIGINT, @MotivoVisita INT, @LimiteArea INT,
            @LimitePaciente INT, @Huella VARCHAR(64), @HuellaAnterior VARCHAR(64),
            @Vence DATETIME2, @Respuesta NVARCHAR(MAX), @Entrada DATETIME2(3);

    -- La huella permite reconocer un reintento de la misma solicitud.
    SET @Huella = CONVERT(VARCHAR(64), HASHBYTES('SHA2_256', CONCAT(
        N'persona=', @IdPersona, N'|area=', COALESCE(CONVERT(VARCHAR(20), @IdArea), 'NULL'),
        N'|motivo=', COALESCE(CONVERT(VARCHAR(20), @IdMotivo), 'NULL'),
        N'|punto=', COALESCE(CONVERT(VARCHAR(20), @IdPunto), 'NULL'),
        N'|hosp=', COALESCE(CONVERT(VARCHAR(30), @IdHospitalizacion), 'NULL'),
        N'|metodo=', COALESCE(@Metodo, 'NULL'))), 2);

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Un bloqueo común mantiene sencillo el orden de todas las escrituras de visitas.
        EXEC @Bloqueo = sys.sp_getapplock @Resource = N'RezV2_Accesos',
            @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @Bloqueo < 0 THROW 52030, N'La operación está ocupada. Reintenta la solicitud.', 1;
        SET @Ahora = SYSUTCDATETIME();

        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u WITH (HOLDLOCK)
            JOIN dbo.Rol AS r WITH (HOLDLOCK) ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdUsuario AND u.activo = 1 AND r.codigo = 'VIGILANTE'
        ) THROW 52011, N'Vigilante no habilitado.', 1;

        IF @ClaveSolicitud IS NOT NULL
        BEGIN
            SELECT @HuellaAnterior = huella_payload, @IdAcceso = id_acceso,
                   @Vence = expiracion_utc
            FROM dbo.SolicitudIdempotente WITH (UPDLOCK, HOLDLOCK)
            WHERE id_usuario = @IdUsuario AND operacion = 'ENTRADA'
              AND clave_idempotencia = @ClaveSolicitud;
            IF @HuellaAnterior IS NOT NULL
            BEGIN
                IF @HuellaAnterior <> @Huella
                    THROW 52031, N'La clave de solicitud ya se usó con otros datos.', 1;
                IF @Vence <= @Ahora OR @IdAcceso IS NULL
                    THROW 52032, N'Revisa el resultado anterior antes de iniciar otra solicitud.', 1;
                COMMIT TRANSACTION;
                SELECT id_acceso, entrada_utc, id_hospitalizacion, id_area
                FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
                RETURN;
            END;
        END;

        IF @Metodo IS NULL OR @Metodo NOT IN ('LECTORA', 'CAMARA', 'MANUAL')
            THROW 52010, N'Método de entrada inválido.', 1;
        IF @IdHospitalizacion IS NULL
            THROW 52015, N'Selecciona el internamiento del paciente que recibirá la visita.', 1;
        IF NOT EXISTS (SELECT 1 FROM dbo.Persona WITH (HOLDLOCK) WHERE id_persona = @IdPersona)
            THROW 52012, N'Registra primero los datos del visitante.', 1;
        IF @IdPunto IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM dbo.PuntoAcceso WITH (HOLDLOCK) WHERE id_punto = @IdPunto AND activo = 1
        ) THROW 52013, N'El punto indicado está inactivo o no existe.', 1;

        SELECT @NumeroTurnos = COUNT(*), @AreaTurno = MIN(id_area)
        FROM dbo.TurnoOperativo WITH (UPDLOCK, HOLDLOCK)
        WHERE id_usuario = @IdUsuario AND cerrado = 0
          AND inicio_utc <= @Ahora AND @Ahora < fin_utc;
        IF @NumeroTurnos <> 1 OR @AreaTurno IS NULL
            THROW 52024, N'El vigilante necesita un único turno vigente con área asignada.', 1;
        IF @IdArea IS NOT NULL AND @IdArea <> @AreaTurno
            THROW 52025, N'El área enviada no corresponde al turno del vigilante.', 1;

        SELECT @MotivoVisita = id_motivo FROM dbo.MotivoIngreso WITH (HOLDLOCK)
        WHERE codigo = 'VISITA_HOSP' AND activo = 1 AND requiere_hospitalizacion = 1;
        IF @MotivoVisita IS NULL OR (@IdMotivo IS NOT NULL AND @IdMotivo <> @MotivoVisita)
            THROW 52014, N'El motivo debe ser visita a paciente hospitalizado.', 1;

        -- Proteger el internamiento y su ubicación hasta confirmar el ingreso.
        SELECT @Paciente = id_paciente FROM dbo.Hospitalizacion WITH (UPDLOCK, HOLDLOCK)
        WHERE id_hospitalizacion = @IdHospitalizacion
          AND salida_utc IS NULL AND ingreso_utc <= @Ahora;
        IF @Paciente IS NULL THROW 52016, N'El internamiento del paciente no está activo.', 1;
        IF @Paciente = @IdPersona THROW 52026, N'El visitante y el paciente deben ser personas distintas.', 1;

        SELECT @AreaPaciente = id_area, @LimitePaciente = limite_visitantes
        FROM dbo.vw_InternamientosVisita WITH (HOLDLOCK)
        WHERE id_hospitalizacion = @IdHospitalizacion;
        IF @AreaPaciente IS NULL
            THROW 52017, N'El paciente necesita una ubicación vigente y coherente en hospitalización.', 1;
        IF @AreaPaciente <> @AreaTurno
            THROW 52017, N'El paciente pertenece a otra área de hospitalización.', 1;

        SELECT @LimiteArea = limite_visitantes FROM dbo.AreaServicio WITH (UPDLOCK, HOLDLOCK)
        WHERE id_area = @AreaTurno AND activo = 1;
        IF @@ROWCOUNT = 0 THROW 52019, N'El área asignada está inactiva o no existe.', 1;
        IF EXISTS (SELECT 1 FROM dbo.RegistroAcceso WITH (UPDLOCK, HOLDLOCK)
                   WHERE id_persona = @IdPersona AND salida_utc IS NULL AND anulado = 0)
            THROW 52027, N'El visitante ya tiene una visita abierta.', 1;
        IF @LimitePaciente IS NOT NULL AND
           (SELECT COUNT(*) FROM dbo.RegistroAcceso
            WHERE id_hospitalizacion = @IdHospitalizacion AND salida_utc IS NULL AND anulado = 0) >= @LimitePaciente
            THROW 52018, N'El paciente alcanzó su cupo de visitantes.', 1;
        IF @LimiteArea IS NOT NULL AND
           (SELECT COUNT(*) FROM dbo.RegistroAcceso
            WHERE id_area = @AreaTurno AND salida_utc IS NULL AND anulado = 0) >= @LimiteArea
            THROW 52020, N'El área alcanzó su aforo de visitantes.', 1;

        SET @Entrada = @Ahora;
        INSERT INTO dbo.RegistroAcceso
            (id_persona, id_area, id_motivo, id_hospitalizacion, id_punto_entrada,
             id_usuario_entrada, metodo_entrada, entrada_utc)
        VALUES (@IdPersona, @AreaTurno, @MotivoVisita, @IdHospitalizacion,
                @IdPunto, @IdUsuario, @Metodo, @Entrada);
        SET @IdAcceso = SCOPE_IDENTITY();
        INSERT INTO dbo.Auditoria(id_usuario, id_acceso, evento, fecha_utc)
        VALUES (@IdUsuario, @IdAcceso, 'ENTRADA', @Ahora);

        IF @ClaveSolicitud IS NOT NULL
        BEGIN
            SET @Respuesta = CONCAT(N'{"id_acceso":', @IdAcceso, N',"entrada_utc":"',
                CONVERT(VARCHAR(23), @Entrada, 126), N'Z","id_hospitalizacion":',
                @IdHospitalizacion, N',"id_area":', @AreaTurno, N'}');
            INSERT INTO dbo.SolicitudIdempotente
                (id_usuario, operacion, clave_idempotencia, huella_payload, codigo_http,
                 respuesta_json, creado_utc, expiracion_utc, id_acceso)
            VALUES (@IdUsuario, 'ENTRADA', @ClaveSolicitud, @Huella, 201,
                    @Respuesta, @Ahora, DATEADD(DAY, 1, @Ahora), @IdAcceso);
        END;
        COMMIT TRANSACTION;
        SELECT id_acceso, entrada_utc, id_hospitalizacion, id_area
        FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 52027, N'El visitante ya tiene una visita abierta.', 1;
        THROW;
    END CATCH;
END;
GO

IF OBJECT_ID(N'dbo.usp_RegistrarSalida', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_RegistrarSalida AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_RegistrarSalida
    @IdPersona BIGINT,
    @IdPunto INT = NULL,
    @IdUsuario INT,
    @ClaveSolicitud UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    SET ANSI_PADDING ON;
    SET ANSI_WARNINGS ON;
    SET ARITHABORT ON;
    SET CONCAT_NULL_YIELDS_NULL ON;
    SET NUMERIC_ROUNDABORT OFF;

    DECLARE @Ahora DATETIME2(3), @Bloqueo INT, @IdAcceso BIGINT,
            @AreaTurno INT, @NumeroTurnos INT, @Huella VARCHAR(64),
            @HuellaAnterior VARCHAR(64), @Vence DATETIME2, @Respuesta NVARCHAR(MAX);
    SET @Huella = CONVERT(VARCHAR(64), HASHBYTES('SHA2_256', CONCAT(
        N'persona=', @IdPersona, N'|punto=', COALESCE(CONVERT(VARCHAR(20), @IdPunto), 'NULL'))), 2);

    BEGIN TRY
        BEGIN TRANSACTION;
        EXEC @Bloqueo = sys.sp_getapplock @Resource = N'RezV2_Accesos',
            @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @Bloqueo < 0 THROW 52030, N'La operación está ocupada. Reintenta la solicitud.', 1;
        SET @Ahora = SYSUTCDATETIME();
        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u WITH (HOLDLOCK)
            JOIN dbo.Rol AS r WITH (HOLDLOCK) ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdUsuario AND u.activo = 1 AND r.codigo = 'VIGILANTE'
        ) THROW 52021, N'Vigilante no habilitado.', 1;

        IF @ClaveSolicitud IS NOT NULL
        BEGIN
            SELECT @HuellaAnterior = huella_payload, @IdAcceso = id_acceso, @Vence = expiracion_utc
            FROM dbo.SolicitudIdempotente WITH (UPDLOCK, HOLDLOCK)
            WHERE id_usuario = @IdUsuario AND operacion = 'SALIDA'
              AND clave_idempotencia = @ClaveSolicitud;
            IF @HuellaAnterior IS NOT NULL
            BEGIN
                IF @HuellaAnterior <> @Huella
                    THROW 52031, N'La clave de solicitud ya se usó con otros datos.', 1;
                IF @Vence <= @Ahora OR @IdAcceso IS NULL
                    THROW 52032, N'Revisa el resultado anterior antes de iniciar otra solicitud.', 1;
                COMMIT TRANSACTION;
                SELECT id_acceso, entrada_utc, salida_utc, salida_hora_conocida,
                       DATEDIFF(SECOND, entrada_utc, salida_utc) AS segundos,
                       DATEDIFF(SECOND, entrada_utc, salida_utc) / 60.0 AS minutos_aproximados
                FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
                RETURN;
            END;
        END;
        IF @IdPunto IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM dbo.PuntoAcceso WITH (HOLDLOCK) WHERE id_punto = @IdPunto AND activo = 1
        ) THROW 52022, N'El punto indicado está inactivo o no existe.', 1;

        SELECT @NumeroTurnos = COUNT(*), @AreaTurno = MIN(id_area)
        FROM dbo.TurnoOperativo WITH (UPDLOCK, HOLDLOCK)
        WHERE id_usuario = @IdUsuario AND cerrado = 0
          AND inicio_utc <= @Ahora AND @Ahora < fin_utc;
        IF @NumeroTurnos <> 1 OR @AreaTurno IS NULL
            THROW 52024, N'El vigilante necesita un único turno vigente con área asignada.', 1;

        -- Se usa el área histórica de la visita. Permite salir después de un alta o traslado.
        SELECT @IdAcceso = id_acceso FROM dbo.RegistroAcceso WITH (UPDLOCK, HOLDLOCK)
        WHERE id_persona = @IdPersona AND id_area = @AreaTurno AND salida_utc IS NULL AND anulado = 0;
        IF @IdAcceso IS NULL THROW 52023, N'No hay una visita abierta de esta persona en tu área.', 1;
        IF EXISTS (SELECT 1 FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso AND entrada_utc > @Ahora)
            THROW 52028, N'La hora de salida es anterior a la entrada. Revisa el reloj del servidor.', 1;

        UPDATE dbo.RegistroAcceso
        SET salida_utc = @Ahora, id_punto_salida = @IdPunto,
            id_usuario_salida = @IdUsuario, salida_hora_conocida = 1
        WHERE id_acceso = @IdAcceso;
        INSERT INTO dbo.Auditoria(id_usuario, id_acceso, evento, fecha_utc)
        VALUES (@IdUsuario, @IdAcceso, 'SALIDA', @Ahora);

        IF @ClaveSolicitud IS NOT NULL
        BEGIN
            SELECT @Respuesta = CONCAT(N'{"id_acceso":', id_acceso, N',"entrada_utc":"',
                CONVERT(VARCHAR(23), entrada_utc, 126), N'Z","salida_utc":"',
                CONVERT(VARCHAR(23), salida_utc, 126), N'Z","salida_hora_conocida":true,"segundos":',
                DATEDIFF(SECOND, entrada_utc, salida_utc), N',"minutos_aproximados":',
                CONVERT(DECIMAL(20,6), DATEDIFF(SECOND, entrada_utc, salida_utc) / 60.0), N'}')
            FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
            INSERT INTO dbo.SolicitudIdempotente
                (id_usuario, operacion, clave_idempotencia, huella_payload, codigo_http,
                 respuesta_json, creado_utc, expiracion_utc, id_acceso)
            VALUES (@IdUsuario, 'SALIDA', @ClaveSolicitud, @Huella, 200,
                    @Respuesta, @Ahora, DATEADD(DAY, 1, @Ahora), @IdAcceso);
        END;
        COMMIT TRANSACTION;
        SELECT id_acceso, entrada_utc, salida_utc, salida_hora_conocida,
               DATEDIFF(SECOND, entrada_utc, salida_utc) AS segundos,
               DATEDIFF(SECOND, entrada_utc, salida_utc) / 60.0 AS minutos_aproximados
        FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

IF OBJECT_ID(N'dbo.usp_RegularizarAcceso', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_RegularizarAcceso AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_RegularizarAcceso
    @IdUsuario INT,
    @IdAcceso BIGINT,
    @Tipo VARCHAR(30),
    @Motivo NVARCHAR(500),
    @Sustento NVARCHAR(200),
    @FechaDeclaradaUtc DATETIME2(3) = NULL,
    @ClaveSolicitud UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    SET ANSI_PADDING ON;
    SET ANSI_WARNINGS ON;
    SET ARITHABORT ON;
    SET CONCAT_NULL_YIELDS_NULL ON;
    SET NUMERIC_ROUNDABORT OFF;

    DECLARE @Ahora DATETIME2(3), @Bloqueo INT, @Entrada DATETIME2(3),
            @SalidaOriginal DATETIME2(3), @UsuarioOriginal INT, @PuntoOriginal INT,
            @Huella VARCHAR(64), @HuellaAnterior VARCHAR(64), @Vence DATETIME2,
            @AccesoAnterior BIGINT, @Respuesta NVARCHAR(MAX);

    -- Las longitudes en la huella distinguen textos que contienen separadores.
    SET @Huella = CONVERT(VARCHAR(64), HASHBYTES('SHA2_256', CONCAT(
        N'acceso=', @IdAcceso, N'|tipo=', COALESCE(@Tipo, 'NULL'),
        N'|fecha=', COALESCE(CONVERT(VARCHAR(23), @FechaDeclaradaUtc, 126), 'NULL'),
        N'|motivo=', COALESCE(CONVERT(VARCHAR(10), DATALENGTH(@Motivo)), 'NULL'), N':', @Motivo,
        N'|sustento=', COALESCE(CONVERT(VARCHAR(10), DATALENGTH(@Sustento)), 'NULL'), N':', @Sustento)), 2);

    BEGIN TRY
        BEGIN TRANSACTION;
        EXEC @Bloqueo = sys.sp_getapplock @Resource = N'RezV2_Accesos',
            @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @Bloqueo < 0 THROW 52030, N'La operación está ocupada. Reintenta la solicitud.', 1;
        SET @Ahora = SYSUTCDATETIME();
        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u WITH (HOLDLOCK)
            JOIN dbo.Rol AS r WITH (HOLDLOCK) ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdUsuario AND u.activo = 1 AND r.codigo = 'ADMINISTRADOR'
        ) THROW 52040, N'La regularización requiere un administrador activo.', 1;

        IF @ClaveSolicitud IS NOT NULL
        BEGIN
            SELECT @HuellaAnterior = huella_payload, @AccesoAnterior = id_acceso, @Vence = expiracion_utc
            FROM dbo.SolicitudIdempotente WITH (UPDLOCK, HOLDLOCK)
            WHERE id_usuario = @IdUsuario AND operacion = 'REGULARIZACION'
              AND clave_idempotencia = @ClaveSolicitud;
            IF @HuellaAnterior IS NOT NULL
            BEGIN
                IF @HuellaAnterior <> @Huella
                    THROW 52031, N'La clave de solicitud ya se usó con otros datos.', 1;
                IF @Vence <= @Ahora OR @AccesoAnterior IS NULL
                    THROW 52032, N'Revisa el resultado anterior antes de iniciar otra solicitud.', 1;
                COMMIT TRANSACTION;
                SELECT id_acceso, entrada_utc, salida_utc, salida_hora_conocida, anulado
                FROM dbo.RegistroAcceso WHERE id_acceso = @AccesoAnterior;
                RETURN;
            END;
        END;

        IF @Tipo IS NULL OR @Tipo NOT IN ('CERRAR_SALIDA_OMITIDA', 'ANULAR_ENTRADA')
            THROW 52041, N'Tipo de regularización inválido.', 1;
        IF @Motivo IS NULL OR LEN(LTRIM(RTRIM(@Motivo))) < 15
           OR @Sustento IS NULL OR LEN(LTRIM(RTRIM(@Sustento))) = 0
            THROW 52042, N'Escribe un motivo de al menos 15 caracteres y un sustento.', 1;
        IF @Tipo = 'ANULAR_ENTRADA' AND @FechaDeclaradaUtc IS NOT NULL
            THROW 52043, N'La anulación no admite una hora declarada de salida.', 1;

        SELECT @Entrada = entrada_utc, @SalidaOriginal = salida_utc,
               @UsuarioOriginal = id_usuario_salida, @PuntoOriginal = id_punto_salida
        FROM dbo.RegistroAcceso WITH (UPDLOCK, HOLDLOCK)
        WHERE id_acceso = @IdAcceso AND salida_utc IS NULL AND anulado = 0;
        IF @Entrada IS NULL THROW 52044, N'La visita no existe o ya está cerrada.', 1;
        IF @Entrada > @Ahora OR (@FechaDeclaradaUtc IS NOT NULL AND
           (@FechaDeclaradaUtc < @Entrada OR @FechaDeclaradaUtc > @Ahora))
            THROW 52045, N'La hora informada debe estar entre la entrada y la corrección.', 1;

        INSERT INTO dbo.RegularizacionAcceso
            (id_acceso, tipo, motivo, sustento, id_usuario_admin, fecha_regularizacion_utc,
             fecha_declarada_utc, salida_original_utc, id_usuario_original, id_punto_original)
        VALUES (@IdAcceso, @Tipo, LTRIM(RTRIM(@Motivo)), LTRIM(RTRIM(@Sustento)), @IdUsuario,
                @Ahora, @FechaDeclaradaUtc, @SalidaOriginal, @UsuarioOriginal, @PuntoOriginal);

        -- La hora técnica cierra el aforo. La bandera aclara si se conoce la salida real.
        UPDATE dbo.RegistroAcceso
        SET salida_utc = COALESCE(@FechaDeclaradaUtc, @Ahora),
            id_usuario_salida = @IdUsuario, id_punto_salida = NULL,
            salida_hora_conocida = CASE WHEN @FechaDeclaradaUtc IS NULL THEN 0 ELSE 1 END,
            anulado = CASE WHEN @Tipo = 'ANULAR_ENTRADA' THEN 1 ELSE 0 END
        WHERE id_acceso = @IdAcceso;
        INSERT INTO dbo.Auditoria(id_usuario, id_acceso, evento, fecha_utc, motivo)
        VALUES (@IdUsuario, @IdAcceso, 'REGULARIZACION', @Ahora, LTRIM(RTRIM(@Motivo)));

        IF @ClaveSolicitud IS NOT NULL
        BEGIN
            SELECT @Respuesta = CONCAT(N'{"id_acceso":', id_acceso, N',"entrada_utc":"',
                CONVERT(VARCHAR(23), entrada_utc, 126), N'Z","salida_utc":"',
                CONVERT(VARCHAR(23), salida_utc, 126), N'Z","salida_hora_conocida":',
                CASE WHEN salida_hora_conocida = 1 THEN 'true' ELSE 'false' END,
                N',"anulado":', CASE WHEN anulado = 1 THEN 'true' ELSE 'false' END, N'}')
            FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
            INSERT INTO dbo.SolicitudIdempotente
                (id_usuario, operacion, clave_idempotencia, huella_payload, codigo_http,
                 respuesta_json, creado_utc, expiracion_utc, id_acceso)
            VALUES (@IdUsuario, 'REGULARIZACION', @ClaveSolicitud, @Huella, 200,
                    @Respuesta, @Ahora, DATEADD(DAY, 1, @Ahora), @IdAcceso);
        END;
        COMMIT TRANSACTION;
        SELECT id_acceso, entrada_utc, salida_utc, salida_hora_conocida, anulado
        FROM dbo.RegistroAcceso WHERE id_acceso = @IdAcceso;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

GO
-- Ejecutar después de los pasos 01 y 02, en la base de pruebas RezV2.
-- Las búsquedas muestran candidatos. La entrada se confirma en el paso 04.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'dbo.usp_AsignarArea', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_AsignarArea AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_AsignarArea
    @IdAdministrador INT,
    @IdUsuario INT,
    @IdArea INT,
    @InicioUtc DATETIME2,
    @FinUtc DATETIME2
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @Bloqueo INT, @IdTurno INT;

    IF @InicioUtc IS NULL OR @FinUtc IS NULL OR @FinUtc <= @InicioUtc
        THROW 52200, N'El fin del turno debe ser posterior al inicio.', 1;

    BEGIN TRY
        BEGIN TRANSACTION;
        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u
            JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdAdministrador AND u.activo = 1
              AND r.codigo = 'ADMINISTRADOR'
        ) THROW 52201, N'Se requiere un administrador habilitado.', 1;

        -- Este bloqueo coordina las asignaciones y cierres de turnos.
        EXEC @Bloqueo = sys.sp_getapplock
            @Resource = N'RezV2_Turnos', @LockMode = 'Exclusive',
            @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @Bloqueo < 0
            THROW 52202, N'No se pudo reservar el registro de turnos. Intenta otra vez.', 1;

        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u
            JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdUsuario AND u.activo = 1
              AND r.codigo = 'VIGILANTE'
        ) THROW 52203, N'El usuario debe ser un vigilante habilitado.', 1;

        IF NOT EXISTS (
            SELECT 1 FROM dbo.AreaServicio
            WHERE id_area = @IdArea AND activo = 1
              AND nombre IN (N'Medicina', N'Pediatría', N'Obstetricia', N'Cirugía')
        ) THROW 52204, N'El área debe ser una de las cuatro áreas habilitadas.', 1;

        -- Los turnos contiguos se permiten. Los intervalos superpuestos se rechazan.
        IF EXISTS (
            SELECT 1 FROM dbo.TurnoOperativo
            WHERE cerrado = 0 AND (id_usuario = @IdUsuario OR id_area = @IdArea)
              AND inicio_utc < @FinUtc AND fin_utc > @InicioUtc
        ) THROW 52205, N'El vigilante o el área ya tiene un turno en ese intervalo.', 1;

        INSERT INTO dbo.TurnoOperativo
            (id_usuario, id_area, id_punto, inicio_utc, fin_utc)
        VALUES (@IdUsuario, @IdArea, NULL, @InicioUtc, @FinUtc);
        SET @IdTurno = SCOPE_IDENTITY();

        INSERT INTO dbo.Auditoria(id_usuario, evento, motivo, valores_nuevos)
        VALUES (@IdAdministrador, 'ASIGNACION_TURNO', N'Asignación de vigilante por área.',
                N'id_turno=' + CONVERT(NVARCHAR(20), @IdTurno));
        COMMIT TRANSACTION;

        SELECT id_turno, id_usuario, id_area, inicio_utc, fin_utc, cerrado
        FROM dbo.TurnoOperativo WHERE id_turno = @IdTurno;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

IF OBJECT_ID(N'dbo.usp_CerrarTurno', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_CerrarTurno AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_CerrarTurno
    @IdAdministrador INT,
    @IdTurno INT,
    @Motivo NVARCHAR(200)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @Bloqueo INT;
    SET @Motivo = LTRIM(RTRIM(@Motivo));
    IF @Motivo IS NULL OR LEN(@Motivo) = 0
        THROW 52206, N'Indica el motivo del cierre de turno.', 1;

    BEGIN TRY
        BEGIN TRANSACTION;
        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u
            JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdAdministrador AND u.activo = 1
              AND r.codigo = 'ADMINISTRADOR'
        ) THROW 52201, N'Se requiere un administrador habilitado.', 1;

        EXEC @Bloqueo = sys.sp_getapplock
            @Resource = N'RezV2_Turnos', @LockMode = 'Exclusive',
            @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @Bloqueo < 0
            THROW 52202, N'No se pudo reservar el registro de turnos. Intenta otra vez.', 1;

        UPDATE dbo.TurnoOperativo
        SET cerrado = 1, fecha_cierre_utc = SYSUTCDATETIME(), motivo_cierre = @Motivo
        WHERE id_turno = @IdTurno AND cerrado = 0;
        IF @@ROWCOUNT = 0
            THROW 52207, N'El turno no existe o ya está cerrado.', 1;

        INSERT INTO dbo.Auditoria(id_usuario, evento, motivo, valores_nuevos)
        VALUES (@IdAdministrador, 'CIERRE_TURNO', @Motivo,
                N'id_turno=' + CONVERT(NVARCHAR(20), @IdTurno));
        COMMIT TRANSACTION;

        SELECT id_turno, id_usuario, id_area, cerrado, fecha_cierre_utc, motivo_cierre
        FROM dbo.TurnoOperativo WHERE id_turno = @IdTurno;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

IF OBJECT_ID(N'dbo.usp_GuardarVinculoFamiliar', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_GuardarVinculoFamiliar AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_GuardarVinculoFamiliar
    @IdAdministrador INT,
    @IdVisitante BIGINT,
    @IdPaciente BIGINT,
    @Parentesco NVARCHAR(40),
    @Sustento NVARCHAR(200),
    @Activo BIT = 1
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @IdVinculo BIGINT, @Anterior NVARCHAR(MAX), @Nuevo NVARCHAR(MAX);
    SET @Parentesco = LTRIM(RTRIM(@Parentesco));
    SET @Sustento = LTRIM(RTRIM(@Sustento));
    IF @Parentesco IS NULL OR LEN(@Parentesco) = 0
       OR @Sustento IS NULL OR LEN(@Sustento) = 0 OR @Activo IS NULL
        THROW 52208, N'Indica el parentesco, el sustento y el estado del vínculo.', 1;
    IF @IdVisitante = @IdPaciente
        THROW 52209, N'El visitante y el paciente deben ser personas diferentes.', 1;

    BEGIN TRY
        BEGIN TRANSACTION;
        IF NOT EXISTS (
            SELECT 1 FROM dbo.Usuario AS u
            JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
            WHERE u.id_usuario = @IdAdministrador AND u.activo = 1
              AND r.codigo = 'ADMINISTRADOR'
        ) THROW 52201, N'Se requiere un administrador habilitado.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE id_persona = @IdVisitante)
            THROW 52210, N'El visitante debe estar registrado.', 1;
        IF NOT EXISTS (SELECT 1 FROM dbo.Paciente WHERE id_persona = @IdPaciente)
            THROW 52211, N'El paciente debe estar registrado.', 1;

        -- Se guarda un vínculo explícito. El nombre o apellido no lo crea.
        SELECT @IdVinculo = id_vinculo,
               @Anterior = N'parentesco=' + parentesco
                         + N'; activo=' + CONVERT(NVARCHAR(1), activo)
                         + N'; sustento=' + sustento
        FROM dbo.VinculoFamiliar WITH (UPDLOCK, HOLDLOCK)
        WHERE id_visitante = @IdVisitante AND id_paciente = @IdPaciente;

        IF @IdVinculo IS NULL
        BEGIN
            INSERT INTO dbo.VinculoFamiliar
                (id_visitante, id_paciente, parentesco, activo, id_usuario_registro, sustento)
            VALUES (@IdVisitante, @IdPaciente, @Parentesco, @Activo, @IdAdministrador, @Sustento);
            SET @IdVinculo = SCOPE_IDENTITY();
        END
        ELSE
            UPDATE dbo.VinculoFamiliar
            SET parentesco = @Parentesco, activo = @Activo,
                sustento = @Sustento
            WHERE id_vinculo = @IdVinculo;

        SET @Nuevo = N'id_vinculo=' + CONVERT(NVARCHAR(20), @IdVinculo)
                   + N'; id_visitante=' + CONVERT(NVARCHAR(20), @IdVisitante)
                   + N'; id_paciente=' + CONVERT(NVARCHAR(20), @IdPaciente)
                   + N'; parentesco=' + @Parentesco
                   + N'; activo=' + CONVERT(NVARCHAR(1), @Activo)
                   + N'; sustento=' + @Sustento;
        INSERT INTO dbo.Auditoria
            (id_usuario, evento, motivo, valores_previos, valores_nuevos)
        VALUES (@IdAdministrador, 'VINCULO_FAMILIAR', @Sustento, @Anterior, @Nuevo);
        COMMIT TRANSACTION;

        SELECT id_vinculo, id_visitante, id_paciente, parentesco, activo
        FROM dbo.VinculoFamiliar WHERE id_vinculo = @IdVinculo;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

IF OBJECT_ID(N'dbo.usp_SugerirFamiliares', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_SugerirFamiliares AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_SugerirFamiliares
    @IdUsuario INT,
    @IdVisitante BIGINT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Ahora DATETIME2 = SYSUTCDATETIME();
    IF NOT EXISTS (
        SELECT 1 FROM dbo.Usuario AS u
        JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
        JOIN dbo.TurnoOperativo AS t ON t.id_usuario = u.id_usuario
        WHERE u.id_usuario = @IdUsuario AND u.activo = 1 AND r.codigo = 'VIGILANTE'
          AND t.cerrado = 0 AND t.inicio_utc <= @Ahora AND t.fin_utc > @Ahora
          AND t.id_area IS NOT NULL
    ) THROW 52212, N'Se requiere un vigilante habilitado con turno de área vigente.', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Persona WHERE id_persona = @IdVisitante)
        THROW 52210, N'El visitante debe estar registrado.', 1;

    SELECT h.id_hospitalizacion, h.id_paciente, p.nombres AS paciente_nombres,
           p.apellidos AS paciente_apellidos, h.id_area, a.nombre AS area_nombre,
           h.sala, h.cama, h.limite_visitantes, v.parentesco
    FROM dbo.VinculoFamiliar AS v
    JOIN dbo.vw_InternamientosVisita AS h ON h.id_paciente = v.id_paciente
    JOIN dbo.Persona AS p ON p.id_persona = h.id_paciente
    JOIN dbo.AreaServicio AS a ON a.id_area = h.id_area
    WHERE v.id_visitante = @IdVisitante AND v.activo = 1
      AND EXISTS (
          SELECT 1 FROM dbo.TurnoOperativo AS t
          JOIN dbo.Usuario AS u ON u.id_usuario = t.id_usuario
          JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
          WHERE t.id_usuario = @IdUsuario AND t.id_area = h.id_area
            AND t.cerrado = 0 AND t.inicio_utc <= @Ahora AND t.fin_utc > @Ahora
            AND u.activo = 1 AND r.codigo = 'VIGILANTE'
      )
    ORDER BY p.apellidos, p.nombres, h.id_hospitalizacion;
END;
GO

IF OBJECT_ID(N'dbo.usp_BuscarPacientes', N'P') IS NULL
    EXEC(N'CREATE PROCEDURE dbo.usp_BuscarPacientes AS RETURN;');
GO
ALTER PROCEDURE dbo.usp_BuscarPacientes
    @IdUsuario INT,
    @Nombre NVARCHAR(120)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Ahora DATETIME2 = SYSUTCDATETIME();
    SET @Nombre = LTRIM(RTRIM(@Nombre));
    IF @Nombre IS NULL OR LEN(@Nombre) = 0
        THROW 52213, N'Escribe un nombre o apellido para buscar.', 1;
    IF NOT EXISTS (
        SELECT 1 FROM dbo.Usuario AS u
        JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
        JOIN dbo.TurnoOperativo AS t ON t.id_usuario = u.id_usuario
        WHERE u.id_usuario = @IdUsuario AND u.activo = 1 AND r.codigo = 'VIGILANTE'
          AND t.cerrado = 0 AND t.inicio_utc <= @Ahora AND t.fin_utc > @Ahora
          AND t.id_area IS NOT NULL
    ) THROW 52212, N'Se requiere un vigilante habilitado con turno de área vigente.', 1;

    SELECT h.id_hospitalizacion, h.id_paciente, p.nombres AS paciente_nombres,
           p.apellidos AS paciente_apellidos, h.id_area, a.nombre AS area_nombre,
           h.sala, h.cama, h.limite_visitantes
    FROM dbo.vw_InternamientosVisita AS h
    JOIN dbo.Persona AS p ON p.id_persona = h.id_paciente
    JOIN dbo.AreaServicio AS a ON a.id_area = h.id_area
    WHERE CHARINDEX(@Nombre, p.nombres + N' ' + p.apellidos) > 0
      AND EXISTS (
          SELECT 1 FROM dbo.TurnoOperativo AS t
          JOIN dbo.Usuario AS u ON u.id_usuario = t.id_usuario
          JOIN dbo.Rol AS r ON r.id_rol = u.id_rol
          WHERE t.id_usuario = @IdUsuario AND t.id_area = h.id_area
            AND t.cerrado = 0 AND t.inicio_utc <= @Ahora AND t.fin_utc > @Ahora
            AND u.activo = 1 AND r.codigo = 'VIGILANTE'
      )
    ORDER BY p.apellidos, p.nombres, h.id_hospitalizacion;
END;
GO
