<?php
declare(strict_types=1);

/**
 * WATHEO - Endpoint de Monitoreo en Tiempo Real y KPIs de Base de Datos (GET)
 * Ruta: /backend/api/monitoreo.php
 *
 * Lee la última lectura de sensores de SQL Server, aplica los parámetros de la
 * planta seleccionada en `dbo.parametros`, genera el estado de alerta de riego
 * y calcula los KPIs reales de las últimas 24 horas directamente desde la BD.
 */

require_once __DIR__ . '/../config/cors.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../database/bootstrap.php';

configurarCabecerasApi(['GET']);

try {
    $db = conectarBD();
    asegurarEsquemaBase($db);

    $tieneParametros = (bool)$db->query(
        "SELECT CASE WHEN OBJECT_ID(N'dbo.parametros', N'U') IS NOT NULL AND COL_LENGTH('dbo.dispositivos', 'parametro_id') IS NOT NULL THEN 1 ELSE 0 END"
    )->fetchColumn();

    $tieneValorAdc = (bool)$db->query(
        "SELECT CASE WHEN COL_LENGTH('dbo.telemetria_sensores', 'valor_adc') IS NOT NULL THEN 1 ELSE 0 END"
    )->fetchColumn();

    $campoAdcSelect = $tieneValorAdc ? 'u.valor_adc' : 'NULL';
    $campoAdcInner  = $tieneValorAdc ? 't.valor_adc,' : '';

    if ($tieneParametros) {
        $sql = "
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
                ISNULL(p.temperatura_aire_minima, 18.00) AS temperatura_aire_minima,
                ISNULL(p.temperatura_aire_maxima, 30.00) AS temperatura_aire_maxima,
                u.humedad_tierra AS humedad_actual,
                u.temperatura_aire,
                u.humedad_aire,
                $campoAdcSelect AS valor_adc,
                CONVERT(VARCHAR(19), u.fecha_hora, 120) AS ultima_lectura,
                DATEDIFF(SECOND, u.fecha_hora, SYSDATETIME()) AS segundos_sin_datos,
                ISNULL(k.total_lecturas_24h, 0) AS total_lecturas_24h,
                ISNULL(k.alertas_riego_24h, 0) AS alertas_riego_24h,
                k.promedio_suelo_24h,
                k.promedio_temp_24h,
                k.promedio_aire_24h
            FROM dbo.dispositivos d
            LEFT JOIN dbo.parametros p ON p.id_parametro = d.parametro_id
            LEFT JOIN dbo.cultivos c ON c.id_cultivo = d.cultivo_id
            OUTER APPLY (
                SELECT TOP (1)
                    t.temperatura_aire,
                    t.humedad_aire,
                    t.humedad_tierra,
                    $campoAdcInner
                    t.fecha_hora
                FROM dbo.telemetria_sensores t
                WHERE t.dispositivo_id = d.id
                ORDER BY t.fecha_hora DESC, t.id DESC
            ) u
            OUTER APPLY (
                SELECT
                    COUNT(*) AS total_lecturas_24h,
                    SUM(CASE WHEN t2.humedad_tierra < COALESCE(p.humedad_suelo_minima, c.humedad_suelo_minima, 45.00) THEN 1 ELSE 0 END) AS alertas_riego_24h,
                    AVG(CAST(t2.humedad_tierra AS float)) AS promedio_suelo_24h,
                    AVG(CAST(t2.temperatura_aire AS float)) AS promedio_temp_24h,
                    AVG(CAST(t2.humedad_aire AS float)) AS promedio_aire_24h
                FROM dbo.telemetria_sensores t2
                WHERE t2.dispositivo_id = d.id
                  AND t2.fecha_hora >= DATEADD(HOUR, -24, SYSDATETIME())
            ) k
            WHERE d.estado = 'Activo'
            ORDER BY d.id
        ";
    } else {
        $sql = "
            SELECT
                dispositivo_id,
                codigo_dispositivo,
                NULL AS parametro_id,
                'maiz' AS clave_planta,
                planta,
                region,
                N'' AS descripcion_planta,
                humedad_suelo_minima,
                humedad_suelo_maxima,
                50.00 AS humedad_aire_minima,
                75.00 AS humedad_aire_maxima,
                18.00 AS temperatura_aire_minima,
                30.00 AS temperatura_aire_maxima,
                humedad_actual,
                temperatura_aire,
                humedad_aire,
                NULL AS valor_adc,
                CONVERT(VARCHAR(19), ultima_lectura, 120) AS ultima_lectura,
                DATEDIFF(SECOND, ultima_lectura, SYSDATETIME()) AS segundos_sin_datos,
                0 AS total_lecturas_24h,
                0 AS alertas_riego_24h,
                NULL AS promedio_suelo_24h,
                NULL AS promedio_temp_24h,
                NULL AS promedio_aire_24h
            FROM dbo.vista_monitoreo_riego
            ORDER BY dispositivo_id
        ";
    }

    $consulta = $db->query($sql);
    $filas = $consulta->fetchAll(PDO::FETCH_ASSOC);

    $dispositivos = array_map(static function (array $f): array {
        $suelo     = $f['humedad_actual'] !== null ? round((float)$f['humedad_actual'], 2) : null;
        $temp      = $f['temperatura_aire'] !== null ? round((float)$f['temperatura_aire'], 2) : null;
        $aire      = $f['humedad_aire'] !== null ? round((float)$f['humedad_aire'], 2) : null;
        $sueloMin  = round((float)$f['humedad_suelo_minima'], 2);
        $sueloMax  = round((float)$f['humedad_suelo_maxima'], 2);
        $aireMin   = round((float)$f['humedad_aire_minima'], 2);
        $aireMax   = round((float)$f['humedad_aire_maxima'], 2);
        $tempMin   = round((float)$f['temperatura_aire_minima'], 2);
        $tempMax   = round((float)$f['temperatura_aire_maxima'], 2);

        if ($suelo === null) {
            $estadoHumedad = 'Sin lecturas';
            $alertaRiego   = 'Esperando lecturas de los sensores';
            $nivelAlerta   = 'SIN_DATOS';
        } elseif ($suelo < $sueloMin) {
            $estadoHumedad = 'Necesita riego';
            $alertaRiego   = 'El cultivo necesita regarse';
            $nivelAlerta   = 'CRITICO_BAJO';
        } elseif ($suelo > $sueloMax) {
            $estadoHumedad = 'Exceso de humedad';
            $alertaRiego   = 'Exceso de humedad: evitar riego';
            $nivelAlerta   = 'CRITICO_ALTO';
        } else {
            $estadoHumedad = 'Dentro del rango';
            $alertaRiego   = 'Humedad óptima: no requiere riego';
            $nivelAlerta   = 'OPTIMO';
        }

        return [
            'dispositivo_id'          => (int)$f['dispositivo_id'],
            'codigo_dispositivo'      => (string)$f['codigo_dispositivo'],
            'parametro_id'            => $f['parametro_id'] !== null ? (int)$f['parametro_id'] : null,
            'clave_planta'            => (string)$f['clave_planta'],
            'planta'                  => (string)$f['planta'],
            'region'                  => (string)$f['region'],
            'descripcion_planta'      => (string)$f['descripcion_planta'],
            'humedad_suelo_minima'    => $sueloMin,
            'humedad_suelo_maxima'    => $sueloMax,
            'humedad_aire_minima'     => $aireMin,
            'humedad_aire_maxima'     => $aireMax,
            'temperatura_aire_minima' => $tempMin,
            'temperatura_aire_maxima' => $tempMax,
            'humedad_actual'          => $suelo,
            'temperatura_aire'        => $temp,
            'humedad_aire'            => $aire,
            'valor_adc'               => $f['valor_adc'] !== null ? (int)$f['valor_adc'] : null,
            'estado_humedad'          => $estadoHumedad,
            'alerta_riego'            => $alertaRiego,
            'nivel_alerta'            => $nivelAlerta,
            'ultima_lectura'          => $f['ultima_lectura'] !== null ? (string)$f['ultima_lectura'] : null,
            'segundos_sin_datos'      => $f['segundos_sin_datos'] !== null ? max(0, (int)$f['segundos_sin_datos']) : null,
            'kpis'                    => [
                'total_lecturas_24h'       => (int)($f['total_lecturas_24h'] ?? 0),
                'alertas_riego_24h'        => (int)($f['alertas_riego_24h'] ?? 0),
                'promedio_suelo_24h'       => $f['promedio_suelo_24h'] !== null ? round((float)$f['promedio_suelo_24h'], 1) : null,
                'promedio_temperatura_24h' => $f['promedio_temp_24h'] !== null ? round((float)$f['promedio_temp_24h'], 1) : null,
                'promedio_aire_24h'        => $f['promedio_aire_24h'] !== null ? round((float)$f['promedio_aire_24h'], 1) : null,
            ],
        ];
    }, $filas);

    if (isset($_GET['envoltorio']) && $_GET['envoltorio'] === '1') {
        responderJson(200, [
            'ok'                 => true,
            'proyecto'           => 'WATHEO',
            'total_dispositivos' => count($dispositivos),
            'dispositivos'       => $dispositivos,
        ]);
    }

    responderJson(200, $dispositivos);
} catch (Throwable $error) {
    error_log('[WATHEO api/monitoreo] ' . $error->getMessage());
    responderJson(500, [
        'ok'    => false,
        'error' => 'No fue posible consultar las mediciones en tiempo real'
    ]);
}
