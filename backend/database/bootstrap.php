<?php
declare(strict_types=1);

/**
 * WATHEO - Inicializador Idempotente de Tablas Auxiliares (dbo.parametros y dbo.registros)
 * Garantiza que las tablas necesarias existan en SQL Server incluso si el usuario
 * aún no ha ejecutado manualmente `backend/database/schema.sql`.
 */

function asegurarEsquemaBase(PDO $db): void
{
    static $inicializado = false;
    if ($inicializado) {
        return;
    }

    try {
        // 1. Tabla dbo.parametros (Sorgo, Maíz, Naranjo, Caña)
        $db->exec("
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
                    fecha_actualizacion DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
                );
            END
        ");

        $plantasSemilla = [
            [
                'clave' => 'sorgo',
                'nombre' => 'Sorgo',
                'suelo_min' => 30.00,
                'suelo_max' => 60.00,
                'aire_min' => 40.00,
                'aire_max' => 70.00,
                'temp_min' => 20.00,
                'temp_max' => 34.00,
                'desc' => 'Cultivo tolerante a sequía; requiere humedad de suelo moderada sin encharcamientos.',
            ],
            [
                'clave' => 'maiz',
                'nombre' => 'Maíz',
                'suelo_min' => 45.00,
                'suelo_max' => 75.00,
                'aire_min' => 50.00,
                'aire_max' => 75.00,
                'temp_min' => 18.00,
                'temp_max' => 30.00,
                'desc' => 'Requiere humedad constante en zona radicular para un buen desarrollo y llenado de grano.',
            ],
            [
                'clave' => 'naranjo',
                'nombre' => 'Naranjo',
                'suelo_min' => 40.00,
                'suelo_max' => 65.00,
                'aire_min' => 50.00,
                'aire_max' => 80.00,
                'temp_min' => 16.00,
                'temp_max' => 30.00,
                'desc' => 'Cítrico sensible al exceso de agua en raíz; mantener humedad equilibrada y buen drenaje.',
            ],
            [
                'clave' => 'cana',
                'nombre' => 'Caña',
                'suelo_min' => 55.00,
                'suelo_max' => 85.00,
                'aire_min' => 60.00,
                'aire_max' => 85.00,
                'temp_min' => 22.00,
                'temp_max' => 35.00,
                'desc' => 'Alta demanda hídrica y climas cálidos para óptimo crecimiento del tallo y sacarosa.',
            ],
        ];

        $stmtSemilla = $db->prepare("
            IF NOT EXISTS (SELECT 1 FROM dbo.parametros WHERE clave_planta = :clave_check)
            BEGIN
                INSERT INTO dbo.parametros (
                    clave_planta, nombre_planta,
                    humedad_suelo_minima, humedad_suelo_maxima,
                    humedad_aire_minima, humedad_aire_maxima,
                    temperatura_aire_minima, temperatura_aire_maxima,
                    descripcion
                ) VALUES (
                    :clave, :nombre,
                    :suelo_min, :suelo_max,
                    :aire_min, :aire_max,
                    :temp_min, :temp_max,
                    :descripcion
                );
            END
        ");

        foreach ($plantasSemilla as $planta) {
            $stmtSemilla->execute([
                ':clave_check' => $planta['clave'],
                ':clave'       => $planta['clave'],
                ':nombre'      => $planta['nombre'],
                ':suelo_min'   => $planta['suelo_min'],
                ':suelo_max'   => $planta['suelo_max'],
                ':aire_min'    => $planta['aire_min'],
                ':aire_max'    => $planta['aire_max'],
                ':temp_min'    => $planta['temp_min'],
                ':temp_max'    => $planta['temp_max'],
                ':descripcion' => $planta['desc'],
            ]);
        }

        // 2. Asegurar columna parametro_id en dbo.dispositivos
        $db->exec("
            IF OBJECT_ID(N'dbo.dispositivos', N'U') IS NOT NULL
               AND COL_LENGTH('dbo.dispositivos', 'parametro_id') IS NULL
            BEGIN
                ALTER TABLE dbo.dispositivos ADD parametro_id INT NULL;
            END
        ");

        $db->exec("
            IF OBJECT_ID(N'dbo.dispositivos', N'U') IS NOT NULL
               AND COL_LENGTH('dbo.dispositivos', 'parametro_id') IS NOT NULL
            BEGIN
                DECLARE @idMaiz INT = (SELECT TOP (1) id_parametro FROM dbo.parametros WHERE clave_planta = 'maiz');
                IF @idMaiz IS NOT NULL
                BEGIN
                    UPDATE dbo.dispositivos
                    SET parametro_id = @idMaiz
                    WHERE parametro_id IS NULL;
                END
            END
        ");

        // 3. Asegurar columna valor_adc en dbo.telemetria_sensores
        $db->exec("
            IF OBJECT_ID(N'dbo.telemetria_sensores', N'U') IS NOT NULL
               AND COL_LENGTH('dbo.telemetria_sensores', 'valor_adc') IS NULL
            BEGIN
                ALTER TABLE dbo.telemetria_sensores ADD valor_adc INT NULL;
            END
        ");

        // 4. Asegurar tabla dbo.registros
        $db->exec("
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
                    fecha_hora DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
                );

                CREATE INDEX IX_registros_fecha_hora
                    ON dbo.registros (fecha_hora DESC);

                CREATE INDEX IX_registros_codigo_fecha
                    ON dbo.registros (codigo_dispositivo, fecha_hora DESC);
            END
        ");

        $inicializado = true;
    } catch (Throwable $e) {
        error_log('[WATHEO asegurarEsquemaBase] ' . $e->getMessage());
    }
}
