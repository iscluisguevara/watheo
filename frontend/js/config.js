/**
 * ============================================================================
 * WATHEO - Configuración del Cliente Frontend (/frontend/js/config.js)
 * ============================================================================
 * Centraliza los endpoints del Backend API (SQL Server) para que toda la
 * interfaz (dashboards, gráficas, KPIs, alertas y parámetros de cultivo)
 * consuma únicamente datos reales de la base de datos.
 */

(function (window) {
  'use strict';

  const enSubcarpetaPages = window.location.pathname.includes('/pages/');
  const prefijoFrontend = enSubcarpetaPages ? '..' : '.';
  const prefijoRaizProyecto = enSubcarpetaPages ? '../..' : '..';

  // Para despliegue en dominios separados, definir window.WATHEO_API_BASE
  const API_BASE_URL = window.WATHEO_API_BASE || (prefijoRaizProyecto + '/backend/api');

  window.WatheoConfig = {
    POLL_INTERVAL_MS: 10000,
    DEFAULT_DEVICE_CODE: 'WATHEO-001',
    DEFAULT_HISTORY_PERIOD: '24h',
    frontendPrefix: prefijoFrontend,
    rootPrefix: prefijoRaizProyecto,
    endpoints: {
      monitoreo: API_BASE_URL + '/monitoreo.php',
      historial: API_BASE_URL + '/historial.php',
      registros: API_BASE_URL + '/registros.php',
      parametros: API_BASE_URL + '/parametros.php',
      recepcionSensor: prefijoRaizProyecto + '/backend/sensores/recibir.php'
    }
  };
})(window);
