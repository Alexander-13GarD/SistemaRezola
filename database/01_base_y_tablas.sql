-- =============================================================================
-- Paso 01: Creación Completa de la Base de Datos RezV2 (18 Tablas, Índices y 2 Vistas)
-- Sistema de Control de Accesos y Visitas a Hospitalización - Hospital Regional Rezola
-- Compatible con SQL Server 2012 o posterior. Ejecutar en SSMS en una PC nueva.
-- =============================================================================
IF DB_ID(N'RezV2') IS NULL CREATE DATABASE RezV2;
GO
USE RezV2;
GO

SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO

BEGIN TRY
    BEGIN TRANSACTION;
    IF OBJECT_ID(N'dbo.Rol', N'U') IS NOT NULL
        THROW 52000, 'RezV2 ya tiene tablas creadas. Revise los scripts existentes en la carpeta database/.', 1;

    -- 1. Catálogos, Roles y Operadores
    CREATE TABLE dbo.Rol (
        id_rol INT IDENTITY(1,1) PRIMARY KEY,
        codigo VARCHAR(20) NOT NULL UNIQUE,
        descripcion NVARCHAR(100) NOT NULL
    );

    CREATE TABLE dbo.Usuario (
        id_usuario INT IDENTITY(1,1) PRIMARY KEY,
        id_rol INT NOT NULL REFERENCES dbo.Rol(id_rol),
        nombre_usuario VARCHAR(50) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        nombres NVARCHAR(100) NOT NULL,
        apellidos NVARCHAR(100) NOT NULL,
        activo BIT NOT NULL DEFAULT 1
    );

    CREATE TABLE dbo.TipoDocumento (
        id_tipo_documento INT IDENTITY(1,1) PRIMARY KEY,
        codigo VARCHAR(10) NOT NULL UNIQUE,
        descripcion NVARCHAR(100) NOT NULL,
        expresion_regular VARCHAR(100) NOT NULL,
        activo BIT NOT NULL DEFAULT 1
    );

    CREATE TABLE dbo.PuntoAcceso (
        id_punto INT IDENTITY(1,1) PRIMARY KEY,
        nombre NVARCHAR(100) NOT NULL UNIQUE,
        activo BIT NOT NULL DEFAULT 1
    );

    CREATE TABLE dbo.AreaServicio (
        id_area INT IDENTITY(1,1) PRIMARY KEY,
        nombre NVARCHAR(100) NOT NULL UNIQUE,
        limite_visitantes INT NULL,
        activo BIT NOT NULL DEFAULT 1,
        CONSTRAINT CK_Area_Limite CHECK (limite_visitantes IS NULL OR limite_visitantes > 0)
    );

    CREATE TABLE dbo.MotivoIngreso (
        id_motivo INT IDENTITY(1,1) PRIMARY KEY,
        codigo VARCHAR(25) NOT NULL UNIQUE,
        descripcion NVARCHAR(100) NOT NULL,
        requiere_hospitalizacion BIT NOT NULL DEFAULT 0,
        activo BIT NOT NULL DEFAULT 1
    );

    -- 2. Personas, Pacientes, Camas, Hospitalización y Vínculos Familiares
    CREATE TABLE dbo.Persona (
        id_persona BIGINT IDENTITY(1,1) PRIMARY KEY,
        tipo_documento VARCHAR(3) NOT NULL,
        numero_documento VARCHAR(15) NOT NULL,
        nombres NVARCHAR(100) NOT NULL,
        apellidos NVARCHAR(100) NOT NULL,
        version ROWVERSION NOT NULL,
        CONSTRAINT UQ_Persona_Documento UNIQUE (tipo_documento, numero_documento),
        CONSTRAINT CK_Persona_Tipo CHECK (tipo_documento IN ('DNI', 'CE', 'PAS')),
        CONSTRAINT CK_Persona_DNI CHECK (
            tipo_documento <> 'DNI' OR
            (LEN(numero_documento) = 8 AND numero_documento NOT LIKE '%[^0-9]%')
        )
    );

    CREATE TABLE dbo.Paciente (
        id_persona BIGINT PRIMARY KEY REFERENCES dbo.Persona(id_persona),
        numero_historia VARCHAR(30) NOT NULL UNIQUE
    );

    CREATE TABLE dbo.Cama (
        id_cama INT IDENTITY(1,1) PRIMARY KEY,
        id_area INT NOT NULL REFERENCES dbo.AreaServicio(id_area),
        sala NVARCHAR(50) NOT NULL,
        numero VARCHAR(15) NOT NULL,
        activo BIT NOT NULL DEFAULT 1,
        CONSTRAINT UQ_Cama_Ubicacion UNIQUE (id_area, sala, numero)
    );

    CREATE TABLE dbo.Hospitalizacion (
        id_hospitalizacion BIGINT IDENTITY(1,1) PRIMARY KEY,
        id_paciente BIGINT NOT NULL REFERENCES dbo.Paciente(id_persona),
        ingreso_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        salida_utc DATETIME2(3) NULL,
        limite_visitantes INT NULL DEFAULT 1,
        id_area_actual INT NULL REFERENCES dbo.AreaServicio(id_area),
        CONSTRAINT CK_Hosp_Limite CHECK (limite_visitantes IS NULL OR limite_visitantes > 0),
        CONSTRAINT CK_Hosp_Fechas CHECK (salida_utc IS NULL OR salida_utc >= ingreso_utc)
    );

    CREATE TABLE dbo.MovimientoCama (
        id_movimiento BIGINT IDENTITY(1,1) PRIMARY KEY,
        id_hospitalizacion BIGINT NOT NULL REFERENCES dbo.Hospitalizacion(id_hospitalizacion),
        id_cama INT NOT NULL REFERENCES dbo.Cama(id_cama),
        desde_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        hasta_utc DATETIME2(3) NULL,
        CONSTRAINT CK_Movimiento_Fechas CHECK (hasta_utc IS NULL OR hasta_utc >= desde_utc)
    );

    CREATE TABLE dbo.VinculoFamiliar (
        id_vinculo BIGINT IDENTITY(1,1) PRIMARY KEY,
        id_visitante BIGINT NOT NULL REFERENCES dbo.Persona(id_persona),
        id_paciente BIGINT NOT NULL REFERENCES dbo.Paciente(id_persona),
        parentesco NVARCHAR(40) NOT NULL,
        activo BIT NOT NULL DEFAULT 1,
        id_usuario_registro INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        sustento NVARCHAR(200) NOT NULL,
        creado_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_VinculoFamiliar UNIQUE (id_visitante, id_paciente),
        CONSTRAINT CK_Vinculo_Personas CHECK (id_visitante <> id_paciente),
        CONSTRAINT CK_Vinculo_Texto CHECK (LEN(LTRIM(RTRIM(parentesco))) > 0 AND LEN(LTRIM(RTRIM(sustento))) > 0)
    );

    -- 3. Turnos por Módulo, Sesiones, Accesos, Idempotencia, Regularización y Auditoría
    CREATE TABLE dbo.TurnoOperativo (
        id_turno INT IDENTITY(1,1) PRIMARY KEY,
        id_usuario INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        id_punto INT NULL REFERENCES dbo.PuntoAcceso(id_punto),
        id_area INT NULL REFERENCES dbo.AreaServicio(id_area),
        inicio_utc DATETIME2(3) NOT NULL,
        fin_utc DATETIME2(3) NOT NULL,
        cerrado BIT NOT NULL DEFAULT 0,
        fecha_cierre_utc DATETIME2(3) NULL,
        motivo_cierre NVARCHAR(200) NULL,
        CONSTRAINT CK_Turno_Fechas CHECK (fin_utc > inicio_utc)
    );

    CREATE TABLE dbo.SesionOperador (
        id_sesion UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        id_usuario INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        token_hash VARCHAR(64) NOT NULL,
        creado_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        ultimo_acceso_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        expiracion_utc DATETIME2(3) NOT NULL,
        revocado BIT NOT NULL DEFAULT 0,
        fecha_revocacion_utc DATETIME2(3) NULL,
        motivo_revocacion VARCHAR(100) NULL
    );

    CREATE TABLE dbo.RegistroAcceso (
        id_acceso BIGINT IDENTITY(1,1) PRIMARY KEY,
        id_persona BIGINT NOT NULL REFERENCES dbo.Persona(id_persona),
        id_area INT NOT NULL REFERENCES dbo.AreaServicio(id_area),
        id_motivo INT NOT NULL REFERENCES dbo.MotivoIngreso(id_motivo),
        id_hospitalizacion BIGINT NULL REFERENCES dbo.Hospitalizacion(id_hospitalizacion),
        id_punto_entrada INT NULL REFERENCES dbo.PuntoAcceso(id_punto),
        id_usuario_entrada INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        metodo_entrada VARCHAR(10) NOT NULL,
        entrada_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        id_punto_salida INT NULL REFERENCES dbo.PuntoAcceso(id_punto),
        id_usuario_salida INT NULL REFERENCES dbo.Usuario(id_usuario),
        salida_utc DATETIME2(3) NULL,
        anulado BIT NOT NULL DEFAULT 0,
        version ROWVERSION NOT NULL,
        salida_hora_conocida BIT NOT NULL DEFAULT 1,
        CONSTRAINT CK_Acceso_Metodo CHECK (metodo_entrada IN ('LECTORA', 'CAMARA', 'MANUAL')),
        CONSTRAINT CK_Acceso_Salida CHECK (
            (salida_utc IS NULL AND id_usuario_salida IS NULL AND id_punto_salida IS NULL)
            OR
            (salida_utc IS NOT NULL AND id_usuario_salida IS NOT NULL AND salida_utc >= entrada_utc)
        )
    );

    CREATE TABLE dbo.SolicitudIdempotente (
        id_solicitud INT IDENTITY(1,1) PRIMARY KEY,
        id_usuario INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        operacion VARCHAR(50) NOT NULL,
        clave_idempotencia UNIQUEIDENTIFIER NOT NULL,
        huella_payload VARCHAR(64) NOT NULL,
        codigo_http INT NOT NULL,
        respuesta_json NVARCHAR(MAX) NOT NULL,
        creado_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        expiracion_utc DATETIME2(3) NOT NULL,
        id_acceso BIGINT NULL REFERENCES dbo.RegistroAcceso(id_acceso),
        CONSTRAINT UQ_Solicitud_Idempotente UNIQUE (id_usuario, operacion, clave_idempotencia)
    );

    CREATE TABLE dbo.RegularizacionAcceso (
        id_regularizacion INT IDENTITY(1,1) PRIMARY KEY,
        id_acceso BIGINT NOT NULL REFERENCES dbo.RegistroAcceso(id_acceso),
        tipo VARCHAR(30) NOT NULL,
        motivo NVARCHAR(500) NOT NULL,
        sustento NVARCHAR(200) NOT NULL,
        id_usuario_admin INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        fecha_regularizacion_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        fecha_declarada_utc DATETIME2(3) NULL,
        salida_original_utc DATETIME2(3) NULL,
        id_usuario_original INT NULL REFERENCES dbo.Usuario(id_usuario),
        id_punto_original INT NULL REFERENCES dbo.PuntoAcceso(id_punto)
    );

    CREATE TABLE dbo.Auditoria (
        id_auditoria BIGINT IDENTITY(1,1) PRIMARY KEY,
        id_usuario INT NOT NULL REFERENCES dbo.Usuario(id_usuario),
        id_acceso BIGINT NULL REFERENCES dbo.RegistroAcceso(id_acceso),
        evento VARCHAR(30) NOT NULL,
        fecha_utc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        resultado VARCHAR(20) NOT NULL DEFAULT 'EXITO',
        correlacion_id VARCHAR(64) NULL,
        motivo NVARCHAR(500) NULL,
        valores_previos NVARCHAR(MAX) NULL,
        valores_nuevos NVARCHAR(MAX) NULL,
        CONSTRAINT CK_Auditoria_Evento CHECK (evento IN (
            'ENTRADA', 'SALIDA', 'LOGIN', 'LOGOUT', 'PASSWORD_CHANGE', 'PASSWORD_RESET',
            'CORRECCION_PERSONA', 'REGULARIZACION', 'CREACION_USUARIO', 'ACTIVACION_USUARIO',
            'DESACTIVACION_USUARIO', 'ASIGNACION_TURNO', 'CIERRE_TURNO', 'VINCULO_FAMILIAR'
        ))
    );

    -- 4. Índices Únicos Filtrados y de Rendimiento
    CREATE UNIQUE INDEX UX_Acceso_Abierto
        ON dbo.RegistroAcceso(id_persona) WHERE salida_utc IS NULL AND anulado = 0;
    CREATE UNIQUE INDEX UX_Hosp_Activa
        ON dbo.Hospitalizacion(id_paciente) WHERE salida_utc IS NULL;
    CREATE UNIQUE INDEX UX_Cama_Ocupada
        ON dbo.MovimientoCama(id_cama) WHERE hasta_utc IS NULL;
    CREATE UNIQUE INDEX UX_Hosp_CamaActual
        ON dbo.MovimientoCama(id_hospitalizacion) WHERE hasta_utc IS NULL;

    CREATE INDEX IX_Acceso_Area_Abierto
        ON dbo.RegistroAcceso(id_area, id_hospitalizacion)
        WHERE salida_utc IS NULL AND anulado = 0;
    CREATE INDEX IX_Acceso_Hosp_Abierto
        ON dbo.RegistroAcceso(id_hospitalizacion)
        WHERE salida_utc IS NULL AND anulado = 0 AND id_hospitalizacion IS NOT NULL;
    CREATE INDEX IX_Acceso_Entrada
        ON dbo.RegistroAcceso(entrada_utc) INCLUDE (id_area, salida_utc, anulado);
    CREATE INDEX IX_Auditoria_Fecha ON dbo.Auditoria(fecha_utc);

    COMMIT TRANSACTION;
    PRINT N'Paso 01 completado: Base de datos RezV2 creada con todas las tablas e índices del nuevo modelo.';
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO

-- 5. Vistas Operativas de Internamientos y Presentes
IF OBJECT_ID(N'dbo.vw_InternamientosVisita', N'V') IS NULL
    EXEC(N'CREATE VIEW dbo.vw_InternamientosVisita AS SELECT 1 AS pendiente;');
GO
ALTER VIEW dbo.vw_InternamientosVisita AS
SELECT h.id_hospitalizacion, h.id_paciente, a.id_area, c.sala, c.numero AS cama,
       h.limite_visitantes
FROM dbo.Hospitalizacion AS h
LEFT JOIN dbo.MovimientoCama AS m ON m.id_hospitalizacion = h.id_hospitalizacion AND m.hasta_utc IS NULL
LEFT JOIN dbo.Cama AS c ON c.id_cama = m.id_cama
JOIN dbo.AreaServicio AS a ON a.id_area = COALESCE(c.id_area, h.id_area_actual)
WHERE h.salida_utc IS NULL AND h.ingreso_utc <= SYSUTCDATETIME() AND a.activo = 1
  AND a.nombre IN (N'Medicina', N'Pediatría', N'Obstetricia', N'Cirugía')
  AND (m.id_movimiento IS NULL OR c.activo = 1)
  AND (h.id_area_actual IS NULL OR c.id_area IS NULL OR h.id_area_actual = c.id_area);
GO

IF OBJECT_ID(N'dbo.vw_VisitasPresentes', N'V') IS NULL
    EXEC(N'CREATE VIEW dbo.vw_VisitasPresentes AS SELECT 1 AS pendiente;');
GO
ALTER VIEW dbo.vw_VisitasPresentes AS
SELECT r.id_acceso, r.id_persona, p.tipo_documento, p.numero_documento,
       p.nombres, p.apellidos, r.id_hospitalizacion, r.id_area, a.nombre AS area,
       r.entrada_utc, r.id_usuario_entrada
FROM dbo.RegistroAcceso AS r
JOIN dbo.Persona AS p ON p.id_persona = r.id_persona
JOIN dbo.AreaServicio AS a ON a.id_area = r.id_area
WHERE r.salida_utc IS NULL AND r.anulado = 0;
GO
