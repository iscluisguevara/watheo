<?php
declare(strict_types=1);

/**
 * WATHEO - Servicio de Conexión y Persistencia de Sensores
 * Recibe los datos del Arduino/ESP32 (sin modificar el firmware), los almacena en
 * `dbo.telemetria_sensores` (incluyendo valor_adc) y evalúa alertas de riego según
 * la planta activa en `dbo.parametros` para guardarlas en `dbo.registros`.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../database/bootstrap.php';

function asegurarTablaRegistros(PDO $db): void
{
    asegurarEsquemaBase($db);
}

/**
 * Guarda la medición del nodo sensor en `dbo.telemetria_sensores` y `dbo.registros`.
 */
function guardarLecturaSensor(PDO $db, array $medicion): array
{
    asegurarEsquemaBase($db);

    $tieneParametroId = (bool)$db->query(
        "SELECT CASE WHEN COL_LENGTH('dbo.dispositivos', 'parametro_id') IS NOT NULL AND OBJECT_ID(N'dbo.parametros', N'U') IS NOT NULL THEN 1 ELSE 0 END"
    )->fetchColumn();

    if ($tieneParametroId) {
        $sqlDisp = "
            SELECT TOP (1)
                d.id,
                d.codigo_dispositivo,
                COALESCE(p.nombre_planta, c.nombre, N'Maíz') AS planta,
                COALESCE(c.region, d.ubicacion_parcela, N'Parcela Principal') AS region,
                COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45.00) AS humedad_suelo_minima,
                COALESCE(p.humedad_suelo_maxima, c.humedad_suelo_maxima, 75.00) AS humedad_suelo_maxima
            FROM dbo.dispositivos d
            LEFT JOIN dbo.parametros p ON p.id_parametro = d.parametro_id
            LEFT JOIN dbo.cultivos c ON c.id_cultivo = d.cultivo_id
            WHERE d.codigo_dispositivo = :codigo
              AND d.estado = 'Activo'
        ";
    } else {
        $sqlDisp = "
            SELECT TOP (1)
                d.id,
                d.codigo_dispositivo,
                ISNULL(c.nombre, N'Maíz') AS planta,
                ISNULL(c.region, N'Parcela Principal') AS region,
                ISNULL(c.humedad_suelo_minima, 45.00) AS humedad_suelo_minima,
                ISNULL(c.humedad_suelo_maxima, 75.00) AS humedad_suelo_maxima
            FROM dbo.dispositivos d
            LEFT JOIN dbo.cultivos c ON c.id_cultivo = d.cultivo_id
            WHERE d.codigo_dispositivo = :codigo
              AND d.estado = 'Activo'
        ";
    }

    $stmtDisp = $db->prepare($sqlDisp);
    $stmtDisp->execute([':codigo' => $medicion['codigo_dispositivo']]);
    $dispositivo = $stmtDisp->fetch(PDO::FETCH_ASSOC);

    if (!$dispositivo) {
        return ['encontrado' => false];
    }

    $dispositivoId = (int)$dispositivo['id'];
    $planta        = (string)$dispositivo['planta'];
    $region        = (string)$dispositivo['region'];
    $minimo        = (float)$dispositivo['humedad_suelo_minima'];
    $maximo        = (float)$dispositivo['humedad_suelo_maxima'];

    // 1. Insertar en dbo.telemetria_sensores (incluyendo valor_adc si la columna existe)
    $tieneValorAdc = (bool)$db->query(
        "SELECT CASE WHEN COL_LENGTH('dbo.telemetria_sensores', 'valor_adc') IS NOT NULL THEN 1 ELSE 0 END"
    )->fetchColumn();

    if ($tieneValorAdc) {
        $stmtInsert = $db->prepare("
            INSERT INTO dbo.telemetria_sensores
                (dispositivo_id, temperatura_aire, humedad_aire, humedad_tierra, valor_adc)
            VALUES
                (:dispositivo_id, :temperatura, :aire, :suelo, :adc)
        ");
        $stmtInsert->execute([
            ':dispositivo_id' => $dispositivoId,
            ':temperatura'    => $medicion['temperatura_aire'],
            ':aire'           => $medicion['humedad_aire'],
            ':suelo'          => $medicion['humedad_tierra'],
            ':adc'            => $medicion['valor_adc'],
        ]);
    } else {
        $stmtInsert = $db->prepare("
            INSERT INTO dbo.telemetria_sensores
                (dispositivo_id, temperatura_aire, humedad_aire, humedad_tierra)
            VALUES
                (:dispositivo_id, :temperatura, :aire, :suelo)
        ");
        $stmtInsert->execute([
            ':dispositivo_id' => $dispositivoId,
            ':temperatura'    => $medicion['temperatura_aire'],
            ':aire'           => $medicion['humedad_aire'],
            ':suelo'          => $medicion['humedad_tierra'],
        ]);
    }

    $telemetriaId = null;
    try {
        $idRaw = $db->lastInsertId();
        $telemetriaId = is_numeric($idRaw) ? (int)$idRaw : null;
    } catch (Throwable) {
        $telemetriaId = null;
    }

    // 2. Evaluar alerta de riego según los parámetros de la planta
    $suelo = (float)$medicion['humedad_tierra'];
    if ($suelo < $minimo) {
        $estadoHumedad = 'Necesita riego';
        $nivelAlerta   = 'CRITICO_BAJO';
        $observaciones = "ALERTA DE RIEGO: El cultivo de {$planta} necesita regarse (humedad {$suelo}% < mínimo {$minimo}%).";
    } elseif ($suelo > $maximo) {
        $estadoHumedad = 'Exceso de humedad';
        $nivelAlerta   = 'CRITICO_ALTO';
        $observaciones = "ALERTA DE EXCESO: Evitar riego en {$planta} (humedad {$suelo}% > máximo {$maximo}%).";
    } else {
        $estadoHumedad = 'Dentro del rango';
        $nivelAlerta   = 'OPTIMO';
        $observaciones = "Humedad óptima para {$planta} ({$minimo}% - {$maximo}%): no requiere riego.";
    }

    // 3. Guardar en dbo.registros si el trigger de SQL Server no lo insertó ya
    try {
        $stmtReg = $db->prepare("
            IF OBJECT_ID(N'dbo.registros', N'U') IS NOT NULL
            AND NOT EXISTS (
                SELECT 1 FROM dbo.registros
                WHERE telemetria_id IS NOT NULL AND telemetria_id = :telemetria_id_check
            )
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
                    observaciones
                ) VALUES (
                    :telemetria_id,
                    :dispositivo_id,
                    :codigo,
                    :planta,
                    :region,
                    :temperatura,
                    :aire,
                    :suelo,
                    :adc,
                    :estado_humedad,
                    :nivel_alerta,
                    :observaciones
                );
            END
        ");
        $stmtReg->execute([
            ':telemetria_id_check' => $telemetriaId ?? -1,
            ':telemetria_id'       => $telemetriaId,
            ':dispositivo_id'      => $dispositivoId,
            ':codigo'              => $medicion['codigo_dispositivo'],
            ':planta'              => $planta,
            ':region'              => $region,
            ':temperatura'         => $medicion['temperatura_aire'],
            ':aire'                => $medicion['humedad_aire'],
            ':suelo'               => $medicion['humedad_tierra'],
            ':adc'                 => $medicion['valor_adc'],
            ':estado_humedad'      => $estadoHumedad,
            ':nivel_alerta'        => $nivelAlerta,
            ':observaciones'       => $observaciones,
        ]);
    } catch (Throwable $e) {
        error_log('[WATHEO registro bitacora] ' . $e->getMessage());
    }

    return [
        'encontrado'     => true,
        'dispositivo_id' => $dispositivoId,
        'planta'         => $planta,
        'estado_humedad' => $estadoHumedad,
        'nivel_alerta'   => $nivelAlerta,
    ];
}
