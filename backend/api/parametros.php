<?php
declare(strict_types=1);

/**
 * WATHEO - Endpoint de Parámetros de Plantas (dbo.parametros)
 *   GET  /backend/api/parametros.php?codigo_dispositivo=WATHEO-001
 *        Devuelve las plantas configuradas en BD (Sorgo, Maíz, Naranjo, Caña),
 *        sus umbrales de humedad/temperatura y la planta actualmente seleccionada.
 *   POST /backend/api/parametros.php
 *        Actualiza la planta seleccionada en SQL Server para el dispositivo.
 */

require_once __DIR__ . '/../config/cors.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../database/bootstrap.php';

configurarCabecerasApi(['GET', 'POST']);

$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    $db = conectarBD();
    asegurarEsquemaBase($db);

    if ($metodo === 'POST') {
        $cuerpo = file_get_contents('php://input');
        $datos  = is_string($cuerpo) ? json_decode($cuerpo, true) : null;

        if (!is_array($datos)) {
            responderJson(400, [
                'ok'    => false,
                'error' => 'Cuerpo JSON inválido'
            ]);
        }

        $codigo = trim((string)($datos['codigo_dispositivo'] ?? 'WATHEO-001'));
        $clave  = strtolower(trim((string)($datos['clave_planta'] ?? '')));
        $idParam = isset($datos['id_parametro']) && is_numeric($datos['id_parametro'])
            ? (int)$datos['id_parametro']
            : null;

        if (!preg_match('/^[A-Za-z0-9_-]{1,60}$/D', $codigo)) {
            responderJson(400, [
                'ok'    => false,
                'error' => 'Código de dispositivo inválido'
            ]);
        }

        if ($idParam !== null) {
            $stmtParam = $db->prepare("
                SELECT TOP (1) *
                FROM dbo.parametros
                WHERE id_parametro = :id
            ");
            $stmtParam->execute([':id' => $idParam]);
        } elseif ($clave !== '') {
            $stmtParam = $db->prepare("
                SELECT TOP (1) *
                FROM dbo.parametros
                WHERE clave_planta = :clave
            ");
            $stmtParam->execute([':clave' => $clave]);
        } else {
            responderJson(400, [
                'ok'    => false,
                'error' => 'Debe especificar clave_planta o id_parametro'
            ]);
        }

        $planta = $stmtParam->fetch(PDO::FETCH_ASSOC);
        if (!$planta) {
            responderJson(404, [
                'ok'    => false,
                'error' => 'Planta no encontrada en la tabla dbo.parametros'
            ]);
        }

        // Verificar dispositivo
        $stmtDisp = $db->prepare("
            SELECT TOP (1) id, cultivo_id
            FROM dbo.dispositivos
            WHERE codigo_dispositivo = :codigo
        ");
        $stmtDisp->execute([':codigo' => $codigo]);
        $dispositivo = $stmtDisp->fetch(PDO::FETCH_ASSOC);

        if (!$dispositivo) {
            responderJson(404, [
                'ok'    => false,
                'error' => 'Dispositivo no encontrado en dbo.dispositivos'
            ]);
        }

        // 1. Actualizar parametro_id en dbo.dispositivos
        $stmtUpdDisp = $db->prepare("
            UPDATE dbo.dispositivos
            SET parametro_id = :id_parametro
            WHERE id = :id_dispositivo
        ");
        $stmtUpdDisp->execute([
            ':id_parametro'   => (int)$planta['id_parametro'],
            ':id_dispositivo' => (int)$dispositivo['id'],
        ]);

        // 2. Mantener sincronizado dbo.cultivos para compatibilidad con consultas heredadas
        if (!empty($dispositivo['cultivo_id'])) {
            try {
                $stmtUpdCult = $db->prepare("
                    UPDATE dbo.cultivos
                    SET nombre = :nombre,
                        humedad_suelo_minima = :suelo_min,
                        humedad_suelo_maxima = :suelo_max
                    WHERE id_cultivo = :cultivo_id
                ");
                $stmtUpdCult->execute([
                    ':nombre'     => (string)$planta['nombre_planta'],
                    ':suelo_min'  => (float)$planta['humedad_suelo_minima'],
                    ':suelo_max'  => (float)$planta['humedad_suelo_maxima'],
                    ':cultivo_id' => (int)$dispositivo['cultivo_id'],
                ]);
            } catch (Throwable $syncErr) {
                error_log('[WATHEO sync cultivo] ' . $syncErr->getMessage());
            }
        }

        responderJson(200, [
            'ok'                 => true,
            'mensaje'            => 'Planta de cultivo actualizada en SQL Server',
            'codigo_dispositivo' => $codigo,
            'planta_activa'      => formatearParametro($planta),
        ]);
    }

    // GET: listar todas las plantas de dbo.parametros y la activa para el dispositivo
    $codigo = trim((string)($_GET['codigo_dispositivo'] ?? 'WATHEO-001'));
    if ($codigo !== '' && !preg_match('/^[A-Za-z0-9_-]{1,60}$/D', $codigo)) {
        responderJson(400, [
            'ok'    => false,
            'error' => 'Código de dispositivo inválido'
        ]);
    }

    $stmtLista = $db->query("
        SELECT
            id_parametro,
            clave_planta,
            nombre_planta,
            humedad_suelo_minima,
            humedad_suelo_maxima,
            humedad_aire_minima,
            humedad_aire_maxima,
            temperatura_aire_minima,
            temperatura_aire_maxima,
            descripcion
        FROM dbo.parametros
        ORDER BY CASE clave_planta
            WHEN 'sorgo' THEN 1
            WHEN 'maiz' THEN 2
            WHEN 'naranjo' THEN 3
            WHEN 'cana' THEN 4
            ELSE 99
        END, id_parametro ASC
    ");
    $filas = $stmtLista->fetchAll(PDO::FETCH_ASSOC);
    $plantas = array_map('formatearParametro', $filas);

    $activa = null;
    if ($codigo !== '') {
        $stmtActiva = $db->prepare("
            SELECT TOP (1) p.*
            FROM dbo.dispositivos d
            INNER JOIN dbo.parametros p ON p.id_parametro = d.parametro_id
            WHERE d.codigo_dispositivo = :codigo
        ");
        $stmtActiva->execute([':codigo' => $codigo]);
        $filaActiva = $stmtActiva->fetch(PDO::FETCH_ASSOC);
        if ($filaActiva) {
            $activa = formatearParametro($filaActiva);
        }
    }

    if ($activa === null && count($plantas) > 0) {
        $activa = $plantas[0];
    }

    responderJson(200, [
        'ok'                 => true,
        'proyecto'           => 'WATHEO',
        'codigo_dispositivo' => $codigo,
        'planta_activa'      => $activa,
        'parametros'         => $plantas,
    ]);
} catch (Throwable $error) {
    error_log('[WATHEO api/parametros] ' . $error->getMessage());
    responderJson(500, [
        'ok'    => false,
        'error' => 'No fue posible consultar o actualizar la tabla dbo.parametros'
    ]);
}

function formatearParametro(array $row): array
{
    return [
        'id_parametro'            => (int)$row['id_parametro'],
        'clave_planta'            => (string)$row['clave_planta'],
        'nombre_planta'           => (string)$row['nombre_planta'],
        'humedad_suelo_minima'    => round((float)$row['humedad_suelo_minima'], 2),
        'humedad_suelo_maxima'    => round((float)$row['humedad_suelo_maxima'], 2),
        'humedad_aire_minima'     => round((float)$row['humedad_aire_minima'], 2),
        'humedad_aire_maxima'     => round((float)$row['humedad_aire_maxima'], 2),
        'temperatura_aire_minima' => round((float)$row['temperatura_aire_minima'], 2),
        'temperatura_aire_maxima' => round((float)$row['temperatura_aire_maxima'], 2),
        'descripcion'             => (string)($row['descripcion'] ?? ''),
    ];
}
