-- =============================================================================
-- WATHEO IoT - Esquema de Base de Datos (SQL Server)
-- Incluye:
--   1. dbo.parametros         (Parámetros específicos por planta: Sorgo, Maíz, Naranjo, Caña)
--   2. dbo.cultivos           (Catálogo base de cultivos / parcelas)
--   3. dbo.dispositivos       (Nodos IoT ESP32 vinculados a dbo.parametros)
--   4. dbo.telemetria_sensores(Lecturas crudas enviadas por el Arduino/ESP32)
--   5. dbo.registros          (Bitácora de lecturas y alertas de riego)
--   6. dbo.trg_telemetria_a_registros (Trigger de sincronización automática)
--   7. dbo.vista_monitoreo_riego      (Vista en tiempo real con alertas de riego)
-- Seguro de ejecutar en una BD nueva o existente (idempotente)
-- =============================================================================

IF DB_ID(N'WATHEO') IS NULL
BEGIN
    CREATE DATABASE [WATHEO];
END
GO

USE [WATHEO];
GO

-- -----------------------------------------------------------------------------
-- 1. TABLA DE PARÁMETROS AGRONÓMICOS POR PLANTA (dbo.parametros)
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.parametros', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.parametros (
        id_parametro INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        clave_planta VARCHAR(40) NOT NULL UNIQUE,
        nombre_planta NVARCHAR(100) NOT NULL UNIQUE,
        humedad_suelo_minima DECIMAL(5,2) NOT NULL,
        humedad_suelo_maxima DECIMAL(5,2) NOT NULL,
        humedad_aire_minima DECIMAL(5,2) NOT NULL,
        humedad_aire_maxima DECIMAL(5,2) NOT NULL,
        temperatura_aire_minima DECIMAL(5,2) NOT NULL,
        temperatura_aire_maxima DECIMAL(5,2) NOT NULL,
        descripcion NVARCHAR(255) NULL,
        fecha_actualizacion DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT CK_parametros_humedad_suelo CHECK (
            humedad_suelo_minima >= 0 AND
            humedad_suelo_maxima <= 100 AND
            humedad_suelo_minima < humedad_suelo_maxima
        ),
        CONSTRAINT CK_parametros_humedad_aire CHECK (
            humedad_aire_minima >= 0 AND
            humedad_aire_maxima <= 100 AND
            humedad_aire_minima < humedad_aire_maxima
        ),
        CONSTRAINT CK_parametros_temperatura CHECK (
            temperatura_aire_minima >= -20 AND
            temperatura_aire_maxima <= 60 AND
            temperatura_aire_minima < temperatura_aire_maxima
        )
    );
END
GO

-- Semilla de parámetros específicos para Sorgo, Maíz, Naranjo y Caña
IF NOT EXISTS (SELECT 1 FROM dbo.parametros WHERE clave_planta = 'sorgo')
BEGIN
    INSERT INTO dbo.parametros (
        clave_planta, nombre_planta,
        humedad_suelo_minima, humedad_suelo_maxima,
        humedad_aire_minima, humedad_aire_maxima,
        temperatura_aire_minima, temperatura_aire_maxima,
        descripcion
    ) VALUES (
        'sorgo', N'Sorgo',
        30.00, 60.00,
        40.00, 70.00,
        20.00, 34.00,
        N'Cultivo tolerante a sequía; requiere humedad de suelo moderada sin encharcamientos.'
    );
END

IF NOT EXISTS (SELECT 1 FROM dbo.parametros WHERE clave_planta = 'maiz')
BEGIN
    INSERT INTO dbo.parametros (
        clave_planta, nombre_planta,
        humedad_suelo_minima, humedad_suelo_maxima,
        humedad_aire_minima, humedad_aire_maxima,
        temperatura_aire_minima, temperatura_aire_maxima,
        descripcion
    ) VALUES (
        'maiz', N'Maíz',
        45.00, 75.00,
        50.00, 75.00,
        18.00, 30.00,
        N'Requiere humedad constante en zona radicular para un buen desarrollo y llenado de grano.'
    );
END

IF NOT EXISTS (SELECT 1 FROM dbo.parametros WHERE clave_planta = 'naranjo')
BEGIN
    INSERT INTO dbo.parametros (
        clave_planta, nombre_planta,
        humedad_suelo_minima, humedad_suelo_maxima,
        humedad_aire_minima, humedad_aire_maxima,
        temperatura_aire_minima, temperatura_aire_maxima,
        descripcion
    ) VALUES (
        'naranjo', N'Naranjo',
        40.00, 65.00,
        50.00, 80.00,
        16.00, 30.00,
        N'Cítrico sensible al exceso de agua en raíz; mantener humedad equilibrada y buen drenaje.'
    );
END

IF NOT EXISTS (SELECT 1 FROM dbo.parametros WHERE clave_planta = 'cana')
BEGIN
    INSERT INTO dbo.parametros (
        clave_planta, nombre_planta,
        humedad_suelo_minima, humedad_suelo_maxima,
        humedad_aire_minima, humedad_aire_maxima,
        temperatura_aire_minima, temperatura_aire_maxima,
        descripcion
    ) VALUES (
        'cana', N'Caña',
        55.00, 85.00,
        60.00, 85.00,
        22.00, 35.00,
        N'Alta demanda hídrica y climas cálidos para óptimo crecimiento del tallo y sacarosa.'
    );
END
GO

-- -----------------------------------------------------------------------------
-- 2. Tabla de Cultivos (Mantenida para compatibilidad y datos de parcela)
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.cultivos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cultivos (
        id_cultivo INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        nombre NVARCHAR(100) NOT NULL,
        region NVARCHAR(120) NOT NULL DEFAULT N'Parcela Principal',
        humedad_suelo_minima DECIMAL(5,2) NOT NULL DEFAULT 45.00,
        humedad_suelo_maxima DECIMAL(5,2) NOT NULL DEFAULT 75.00,
        temperatura_optima_min DECIMAL(5,2) NOT NULL DEFAULT 18.00,
        temperatura_optima_max DECIMAL(5,2) NOT NULL DEFAULT 30.00,
        fecha_creacion DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT CK_cultivos_humedad_rango CHECK (
            humedad_suelo_minima >= 0 AND
            humedad_suelo_maxima <= 100 AND
            humedad_suelo_minima < humedad_suelo_maxima
        )
    );
END
GO

-- -----------------------------------------------------------------------------
-- 3. Tabla de Dispositivos / Nodos IoT (ESP32) vinculados a dbo.parametros
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.dispositivos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.dispositivos (
        id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        codigo_dispositivo VARCHAR(60) NOT NULL UNIQUE,
        cultivo_id INT NOT NULL,
        parametro_id INT NULL,
        ubicacion_parcela NVARCHAR(150) NOT NULL DEFAULT N'Parcela Principal',
        estado VARCHAR(20) NOT NULL DEFAULT 'Activo',
        fecha_alta DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT FK_dispositivos_cultivos FOREIGN KEY (cultivo_id)
            REFERENCES dbo.cultivos(id_cultivo),
        CONSTRAINT FK_dispositivos_parametros FOREIGN KEY (parametro_id)
            REFERENCES dbo.parametros(id_parametro)
    );
END
ELSE IF COL_LENGTH('dbo.dispositivos', 'parametro_id') IS NULL
BEGIN
    ALTER TABLE dbo.dispositivos ADD parametro_id INT NULL;
    ALTER TABLE dbo.dispositivos
        ADD CONSTRAINT FK_dispositivos_parametros FOREIGN KEY (parametro_id)
            REFERENCES dbo.parametros(id_parametro);
END
GO

-- Datos semilla iniciales (si la BD es nueva) y asignación por defecto a Maíz
IF NOT EXISTS (SELECT 1 FROM dbo.cultivos)
BEGIN
    INSERT INTO dbo.cultivos (nombre, region, humedad_suelo_minima, humedad_suelo_maxima, temperatura_optima_min, temperatura_optima_max)
    VALUES (N'Maíz', N'Parcela Principal', 45.00, 75.00, 18.00, 30.00);
END

DECLARE @parametroMaiz INT = (SELECT TOP (1) id_parametro FROM dbo.parametros WHERE clave_planta = 'maiz');
IF @parametroMaiz IS NULL
BEGIN
    SET @parametroMaiz = (SELECT TOP (1) id_parametro FROM dbo.parametros ORDER BY id_parametro);
END

IF NOT EXISTS (SELECT 1 FROM dbo.dispositivos WHERE codigo_dispositivo = 'WATHEO-001')
BEGIN
    DECLARE @cultivoDefault INT = (SELECT TOP (1) id_cultivo FROM dbo.cultivos ORDER BY id_cultivo);
    INSERT INTO dbo.dispositivos (codigo_dispositivo, cultivo_id, parametro_id, ubicacion_parcela, estado)
    VALUES ('WATHEO-001', @cultivoDefault, @parametroMaiz, N'Parcela Principal', 'Activo');
END
ELSE
BEGIN
    UPDATE dbo.dispositivos
    SET parametro_id = @parametroMaiz
    WHERE parametro_id IS NULL;
END
GO

-- -----------------------------------------------------------------------------
-- 4. Tabla de Telemetría Cruda de Sensores (ESP32 -> SQL Server)
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.telemetria_sensores', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.telemetria_sensores (
        id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        dispositivo_id INT NOT NULL,
        temperatura_aire DECIMAL(5,2) NOT NULL,
        humedad_aire DECIMAL(5,2) NOT NULL,
        humedad_tierra DECIMAL(5,2) NOT NULL,
        valor_adc INT NULL,
        fecha_hora DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT FK_telemetria_dispositivos FOREIGN KEY (dispositivo_id)
            REFERENCES dbo.dispositivos(id)
    );

    CREATE INDEX IX_telemetria_dispositivo_fecha
        ON dbo.telemetria_sensores (dispositivo_id, fecha_hora DESC);
END
ELSE IF COL_LENGTH('dbo.telemetria_sensores', 'valor_adc') IS NULL
BEGIN
    ALTER TABLE dbo.telemetria_sensores ADD valor_adc INT NULL;
END
GO

-- -----------------------------------------------------------------------------
-- 5. TABLA DE REGISTROS (Bitácora de lecturas y alertas de riego)
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.registros', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.registros (
        id_registro BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        telemetria_id BIGINT NULL,
        dispositivo_id INT NOT NULL,
        codigo_dispositivo VARCHAR(60) NOT NULL,
        planta NVARCHAR(100) NOT NULL DEFAULT N'Sin asignar',
        region NVARCHAR(120) NOT NULL DEFAULT N'Parcela Principal',
        temperatura_aire DECIMAL(5,2) NOT NULL,
        humedad_aire DECIMAL(5,2) NOT NULL,
        humedad_suelo DECIMAL(5,2) NOT NULL,
        valor_adc INT NULL,
        estado_humedad NVARCHAR(40) NOT NULL,
        nivel_alerta VARCHAR(20) NOT NULL DEFAULT 'OPTIMO',
        observaciones NVARCHAR(255) NULL,
        fecha_hora DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT FK_registros_dispositivos FOREIGN KEY (dispositivo_id)
            REFERENCES dbo.dispositivos(id)
    );

    CREATE INDEX IX_registros_fecha_hora
        ON dbo.registros (fecha_hora DESC);

    CREATE INDEX IX_registros_codigo_fecha
        ON dbo.registros (codigo_dispositivo, fecha_hora DESC);

    CREATE INDEX IX_registros_nivel_alerta
        ON dbo.registros (nivel_alerta, fecha_hora DESC);
END
GO

-- -----------------------------------------------------------------------------
-- 6. Trigger Automático: Evalúa parámetros de la planta y registra alertas
-- -----------------------------------------------------------------------------
CREATE OR ALTER TRIGGER dbo.trg_telemetria_a_registros
ON dbo.telemetria_sensores
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO dbo.registros (
        telemetria_id,
        dispositivo_id,
        codigo_dispositivo,
        planta,
        region,
        temperatura_aire,
        humedad_aire,
        humedad_suelo,
        valor_adc,
        estado_humedad,
        nivel_alerta,
        observaciones,
        fecha_hora
    )
    SELECT
        i.id,
        i.dispositivo_id,
        d.codigo_dispositivo,
        COALESCE(p.nombre_planta, c.nombre, N'Sin asignar'),
        COALESCE(c.region, d.ubicacion_parcela, N'Parcela Principal'),
        i.temperatura_aire,
        i.humedad_aire,
        i.humedad_tierra,
        i.valor_adc,
        CASE
            WHEN i.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45) THEN N'Necesita riego'
            WHEN i.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75) THEN N'Exceso de humedad'
            ELSE N'Dentro del rango'
        END,
        CASE
            WHEN i.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45) THEN 'CRITICO_BAJO'
            WHEN i.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75) THEN 'CRITICO_ALTO'
            ELSE 'OPTIMO'
        END,
        CASE
            WHEN i.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45)
                THEN N'ALERTA DE RIEGO: El cultivo de ' + COALESCE(p.nombre_planta, c.nombre, N'planta') + N' necesita regarse (suelo < ' + CAST(COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45) AS NVARCHAR(10)) + N'%).'
            WHEN i.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75)
                THEN N'ALERTA DE EXCESO: Evitar riego en ' + COALESCE(p.nombre_planta, c.nombre, N'planta') + N' (suelo > ' + CAST(COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75) AS NVARCHAR(10)) + N'%).'
            ELSE N'Humedad óptima: el cultivo no requiere riego en este momento.'
        END,
        ISNULL(i.fecha_hora, SYSDATETIME())
    FROM inserted i
    INNER JOIN dbo.dispositivos d ON d.id = i.dispositivo_id
    LEFT JOIN dbo.parametros p ON p.id_parametro = d.parametro_id
    LEFT JOIN dbo.cultivos c ON c.id_cultivo = d.cultivo_id
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.registros r
        WHERE r.telemetria_id = i.id
    );
END
GO

-- -----------------------------------------------------------------------------
-- 7. Migración inicial de historial existente hacia dbo.registros (si está vacía)
-- -----------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.registros)
   AND OBJECT_ID(N'dbo.telemetria_sensores', N'U') IS NOT NULL
BEGIN
    INSERT INTO dbo.registros (
        telemetria_id,
        dispositivo_id,
        codigo_dispositivo,
        planta,
        region,
        temperatura_aire,
        humedad_aire,
        humedad_suelo,
        valor_adc,
        estado_humedad,
        nivel_alerta,
        observaciones,
        fecha_hora
    )
    SELECT TOP (1000)
        t.id,
        t.dispositivo_id,
        d.codigo_dispositivo,
        COALESCE(p.nombre_planta, c.nombre, N'Sin asignar'),
        COALESCE(c.region, d.ubicacion_parcela, N'Parcela Principal'),
        t.temperatura_aire,
        t.humedad_aire,
        t.humedad_tierra,
        t.valor_adc,
        CASE
            WHEN t.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45) THEN N'Necesita riego'
            WHEN t.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75) THEN N'Exceso de humedad'
            ELSE N'Dentro del rango'
        END,
        CASE
            WHEN t.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45) THEN 'CRITICO_BAJO'
            WHEN t.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75) THEN 'CRITICO_ALTO'
            ELSE 'OPTIMO'
        END,
        CASE
            WHEN t.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45)
                THEN N'ALERTA DE RIEGO: El cultivo necesita regarse.'
            WHEN t.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75)
                THEN N'ALERTA DE EXCESO: Evitar riego.'
            ELSE N'Humedad óptima: el cultivo no requiere riego.'
        END,
        t.fecha_hora
    FROM dbo.telemetria_sensores t
    INNER JOIN dbo.dispositivos d ON d.id = t.dispositivo_id
    LEFT JOIN dbo.parametros p ON p.id_parametro = d.parametro_id
    LEFT JOIN dbo.cultivos c ON c.id_cultivo = d.cultivo_id
    ORDER BY t.fecha_hora ASC;
END
GO

-- -----------------------------------------------------------------------------
-- 8. Vista de Monitoreo en Tiempo Real (con parámetros de dbo.parametros y alertas)
-- -----------------------------------------------------------------------------
CREATE OR ALTER VIEW dbo.vista_monitoreo_riego AS
SELECT
    d.id AS dispositivo_id,
    d.codigo_dispositivo,
    p.id_parametro AS parametro_id,
    ISNULL(p.clave_planta, 'maiz') AS clave_planta,
    COALESCE(p.nombre_planta, c.nombre, N'Maíz') AS planta,
    COALESCE(c.region, d.ubicacion_parcela, N'Parcela Principal') AS region,
    ISNULL(p.descripcion, N'') AS descripcion_planta,
    COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45.00) AS humedad_suelo_minima,
    COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75.00) AS humedad_suelo_maxima,
    ISNULL(p.humedad_aire_minima, 50.00) AS humedad_aire_minima,
    ISNULL(p.humedad_aire_maxima, 75.00) AS humedad_aire_maxima,
    COALESCE(p.temperatura_aire_minima, c.temperatura_optima_min, 18.00) AS temperatura_aire_minima,
    COALESCE(p.temperatura_aire_maxima, c.temperatura_optima_max, 30.00) AS temperatura_aire_maxima,
    u.humedad_tierra AS humedad_actual,
    u.temperatura_aire,
    u.humedad_aire,
    u.valor_adc,
    CASE
        WHEN u.humedad_tierra IS NULL THEN N'Sin lecturas'
        WHEN u.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45.00) THEN N'Necesita riego'
        WHEN u.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75.00) THEN N'Exceso de humedad'
        ELSE N'Dentro del rango'
    END AS estado_humedad,
    CASE
        WHEN u.humedad_tierra IS NULL THEN N'Esperando lecturas del sensor'
        WHEN u.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45.00) THEN N'El cultivo necesita regarse'
        WHEN u.humedad_tierra > COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75.00) THEN N'Exceso de humedad: evitar riego'
        ELSE N'Humedad óptima: no requiere riego'
    END AS alerta_riego,
    u.fecha_hora AS ultima_lectura
FROM dbo.dispositivos d
LEFT JOIN dbo.parametros p ON p.id_parametro = d.parametro_id
LEFT JOIN dbo.cultivos c ON c.id_cultivo = d.cultivo_id
OUTER APPLY (
    SELECT TOP (1)
        t.temperatura_aire,
        t.humedad_aire,
        t.humedad_tierra,
        t.valor_adc,
        t.fecha_hora
    FROM dbo.telemetria_sensores t
    WHERE t.dispositivo_id = d.id
    ORDER BY t.fecha_hora DESC, t.id DESC
) u
WHERE d.estado = 'Activo';
GO
