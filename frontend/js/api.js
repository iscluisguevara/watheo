/**
 * ============================================================================
 * WATHEO - Cliente API de Base de Datos (/frontend/js/api.js)
 * ============================================================================
 * Consume exclusivamente datos reales desde SQL Server:
 *   - GET  /backend/api/monitoreo.php  (última lectura, alertas y KPIs 24h)
 *   - GET  /backend/api/historial.php  (series históricas para gráficas)
 *   - GET  /backend/api/parametros.php (catálogo de plantas: Sorgo, Maíz, Naranjo, Caña)
 *   - POST /backend/api/parametros.php (guardar planta seleccionada en SQL Server)
 *   - GET  /backend/api/registros.php  (tabla de registros y bitácora)
 */

(function (window) {
  'use strict';

  const cfg = window.WatheoConfig || {
    POLL_INTERVAL_MS: 10000,
    DEFAULT_DEVICE_CODE: 'WATHEO-001',
    DEFAULT_HISTORY_PERIOD: '24h',
    endpoints: {
      monitoreo: '../backend/api/monitoreo.php',
      historial: '../backend/api/historial.php',
      registros: '../backend/api/registros.php',
      parametros: '../backend/api/parametros.php'
    }
  };

  const POLL_MS = cfg.POLL_INTERVAL_MS;
  const DEVICE_PREFERRED = cfg.DEFAULT_DEVICE_CODE;

  let payload = null;
  let allDevices = [];
  let cropCatalog = [];
  let activePeriod = cfg.DEFAULT_HISTORY_PERIOD || '24h';
  let lastError = null;
  let lastFetchSuccess = null;
  let lastAgeSeconds = null;

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const v = Number(value);
    return Number.isFinite(v) ? v : null;
  }

  function fmt(value) {
    return value == null ? '--' : Math.round(value * 10) / 10;
  }

  function dateString(value) {
    return value ? String(value).replace(' ', 'T') : null;
  }

  function buildThresholds(row) {
    const soilMin = toNumber(row.humedad_suelo_minima);
    const soilMax = toNumber(row.humedad_suelo_maxima);
    const airMin  = toNumber(row.humedad_aire_minima);
    const airMax  = toNumber(row.humedad_aire_maxima);
    const tempMin = toNumber(row.temperatura_aire_minima);
    const tempMax = toNumber(row.temperatura_aire_maxima);

    return {
      soilMoisture:
        soilMin !== null && soilMax !== null
          ? {
              unit: '%',
              criticalLow: soilMin - 0.01,
              optimalMin: soilMin,
              optimalMax: soilMax,
              criticalHigh: soilMax + 0.01,
              optimalLabel: `${soilMin}% - ${soilMax}%`
            }
          : null,
      airHumidity:
        airMin !== null && airMax !== null
          ? {
              unit: '%',
              criticalLow: Math.max(0, airMin - 10),
              optimalMin: airMin,
              optimalMax: airMax,
              criticalHigh: Math.min(100, airMax + 10),
              optimalLabel: `${airMin}% - ${airMax}%`
            }
          : null,
      ambientTemp:
        tempMin !== null && tempMax !== null
          ? {
              unit: '°C',
              criticalLow: tempMin - 4,
              optimalMin: tempMin,
              optimalMax: tempMax,
              criticalHigh: tempMax + 4,
              optimalLabel: `${tempMin}°C - ${tempMax}°C`
            }
          : null
    };
  }

  function formatHistoryLabel(iso, periodo) {
    const str = String(iso || '');
    const m = str.match(/^\d{4}-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (!m) return str.slice(11, 16) || str;
    return periodo === '24h' ? `${m[3]}:${m[4]}` : `${m[2]}/${m[1]} ${m[3]}h`;
  }

  function createHistory(rows, periodo) {
    return {
      periodo: periodo,
      labels: rows.map(x => formatHistoryLabel(x.fecha_hora, periodo)),
      soilMoistureSeries: rows.map(x => toNumber(x.humedad_suelo)),
      ambientTempSeries: rows.map(x => toNumber(x.temperatura_aire)),
      airHumiditySeries: rows.map(x => toNumber(x.humedad_aire))
    };
  }

  function makePayload(row, historyData) {
    const soil = toNumber(row.humedad_actual);
    const temp = toNumber(row.temperatura_aire);
    const air  = toNumber(row.humedad_aire);
    const adc  = toNumber(row.valor_adc);
    const kpisRaw = row.kpis || {};

    return {
      thresholds: buildThresholds(row),
      data: {
        deviceId: row.codigo_dispositivo || DEVICE_PREFERRED,
        plotName: row.region || 'Parcela Principal',
        parametroId: toNumber(row.parametro_id),
        plantKey: row.clave_planta || '',
        cropType: row.planta || 'Sin asignar',
        cropDescription: row.descripcion_planta || '',
        lastReadingISO: dateString(row.ultima_lectura),
        secondsWithoutReading: toNumber(row.segundos_sin_datos),
        hasReading: soil !== null && temp !== null && air !== null,
        sensors: {
          soilMoisture: soil,
          ambientTemperature: temp,
          airHumidity: air,
          valorAdc: adc
        },
        irrigationAlert: {
          statusLabel: row.estado_humedad || 'Sin lecturas',
          message: row.alerta_riego || 'Esperando lecturas de los sensores',
          level: row.nivel_alerta || 'SIN_DATOS'
        },
        kpis: {
          totalReadings24h: toNumber(kpisRaw.total_lecturas_24h) ?? 0,
          irrigationAlerts24h: toNumber(kpisRaw.alertas_riego_24h) ?? 0,
          avgSoil24h: toNumber(kpisRaw.promedio_suelo_24h),
          avgTemp24h: toNumber(kpisRaw.promedio_temperatura_24h),
          avgAir24h: toNumber(kpisRaw.promedio_aire_24h)
        },
        history: historyData || createHistory([], activePeriod)
      }
    };
  }

  function updateStatus() {
    let bar = document.getElementById('watheo-live-indicator');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'watheo-live-indicator';
      bar.setAttribute('role', 'status');
      bar.setAttribute('aria-live', 'polite');
      document.body.prepend(bar);
    }

    const failed = Boolean(lastError);
    let message = failed
      ? `Sin conexión con SQL Server / API: ${lastError}`
      : 'Consultando mediciones desde SQL Server...';

    if (!failed && payload) {
      const t = payload.data.lastReadingISO;
      const crop = payload.data.cropType;
      if (!payload.data.hasReading) {
        message = `● Conectado a SQL Server · ${payload.data.deviceId} (${crop}) · En espera de la primera lectura del sensor`;
      } else if (lastAgeSeconds !== null && lastAgeSeconds > 180) {
        message = `⚠ Sin lecturas nuevas hace ${Math.round(lastAgeSeconds / 60)} min · ${payload.data.deviceId} (${crop})`;
      } else {
        message = `● SQL Server conectado · ${payload.data.deviceId} · Cultivo: ${crop} · Última lectura: ${t ? t.replace('T', ' ') : 'Sin fecha'}`;
      }
    }

    if (failed && payload) {
      message += ' · Mostrando último estado recibido';
    }

    bar.className =
      'watheo-live-indicator ' +
      (failed ? 'watheo-connection-error' : 'watheo-connection-ok');
    bar.textContent = message;
  }

  async function loadJson(url, options = {}) {
    const resp = await fetch(url, {
      cache: 'no-store',
      headers: Object.assign({ Accept: 'application/json' }, options.headers || {}),
      method: options.method || 'GET',
      body: options.body
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      const msg = (data && data.error) ? data.error : `HTTP ${resp.status} en ${url}`;
      throw new Error(msg);
    }
    return data;
  }

  async function fetchParametros(codigoDispositivo) {
    const code = codigoDispositivo || (payload && payload.data.deviceId) || DEVICE_PREFERRED;
    const url = cfg.endpoints.parametros + '?codigo_dispositivo=' + encodeURIComponent(code);
    const resp = await loadJson(url);
    if (Array.isArray(resp.parametros)) {
      cropCatalog = resp.parametros;
    }
    return resp;
  }

  async function selectPlant(clavePlanta, codigoDispositivo) {
    const code = codigoDispositivo || (payload && payload.data.deviceId) || DEVICE_PREFERRED;
    const resp = await loadJson(cfg.endpoints.parametros, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        codigo_dispositivo: code,
        clave_planta: clavePlanta
      })
    });
    await refresh();
    return resp;
  }

  async function setHistoryPeriod(periodo) {
    if (!['24h', '7d', '30d'].includes(periodo)) return;
    activePeriod = periodo;
    await refresh();
  }

  async function refresh() {
    try {
      const raw = await loadJson(cfg.endpoints.monitoreo);
      const rows = Array.isArray(raw)
        ? raw
        : Array.isArray(raw.dispositivos)
        ? raw.dispositivos
        : [];

      if (!rows.length) {
        throw new Error('No hay dispositivos activos registrados en dbo.dispositivos');
      }

      allDevices = rows;
      const current =
        rows.find(r => r.codigo_dispositivo === DEVICE_PREFERRED) || rows[0];

      // Consultar historial real de SQL Server y catálogo de plantas en paralelo
      const histUrl =
        cfg.endpoints.historial +
        '?codigo_dispositivo=' +
        encodeURIComponent(current.codigo_dispositivo) +
        '&periodo=' +
        encodeURIComponent(activePeriod);

      const [histRes, paramRes] = await Promise.allSettled([
        loadJson(histUrl),
        fetchParametros(current.codigo_dispositivo)
      ]);

      let historyObj = createHistory([], activePeriod);
      if (histRes.status === 'fulfilled' && histRes.value) {
        const hist = histRes.value;
        if (Array.isArray(hist.lecturas)) {
          historyObj = createHistory(hist.lecturas, activePeriod);
        }
        if (toNumber(hist.segundos_sin_datos) !== null) {
          lastAgeSeconds = toNumber(hist.segundos_sin_datos);
        } else {
          lastAgeSeconds = toNumber(current.segundos_sin_datos);
        }
      } else {
        lastAgeSeconds = toNumber(current.segundos_sin_datos);
      }

      if (paramRes.status === 'fulfilled' && paramRes.value && Array.isArray(paramRes.value.parametros)) {
        cropCatalog = paramRes.value.parametros;
      }

      payload = makePayload(current, historyObj);
      lastError = null;
      lastFetchSuccess = new Date();

      updateStatus();
      window.dispatchEvent(
        new CustomEvent('watheo:updated', {
          detail: {
            periodo: activePeriod,
            catalogCount: cropCatalog.length
          }
        })
      );
    } catch (e) {
      lastError = e.message || 'Error de conexión con la base de datos';
      updateStatus();
      window.dispatchEvent(new Event('watheo:error'));
    }
  }

  async function fetchRegistros(filtros = {}) {
    const params = new URLSearchParams();
    if (filtros.codigo_dispositivo) {
      params.set('codigo_dispositivo', filtros.codigo_dispositivo);
    }
    if (filtros.nivel_alerta) {
      params.set('nivel_alerta', filtros.nivel_alerta);
    }
    if (filtros.limite) {
      params.set('limite', String(filtros.limite));
    }
    const query = params.toString();
    const url = cfg.endpoints.registros + (query ? '?' + query : '');
    return await loadJson(url);
  }

  function assistantAnswer(question) {
    if (!payload) {
      return 'Todavía no hay conexión con la base de datos SQL Server. Verifica que el backend esté activo.';
    }
    const d = payload.data;
    const s = d.sensors;
    const t = payload.thresholds;
    const v = String(question).toLowerCase();

    if (!d.hasReading) {
      return `El cultivo activo es ${d.cropType} (${d.deviceId}), pero aún no se han recibido mediciones del ESP32 en SQL Server.`;
    }

    const soilMin = t.soilMoisture ? t.soilMoisture.optimalMin : null;
    const soilMax = t.soilMoisture ? t.soilMoisture.optimalMax : null;
    const airMin  = t.airHumidity ? t.airHumidity.optimalMin : null;
    const airMax  = t.airHumidity ? t.airHumidity.optimalMax : null;
    const tempMin = t.ambientTemp ? t.ambientTemp.optimalMin : null;
    const tempMax = t.ambientTemp ? t.ambientTemp.optimalMax : null;

    if (v.includes('parametro') || v.includes('parámetro') || v.includes('planta') || v.includes('cultivo') || v === 'q_crop_params') {
      return `Planta seleccionada en base de datos: ${d.cropType}. Parámetros óptimos (dbo.parametros): Humedad del suelo ${soilMin}% - ${soilMax}%, Humedad del aire ${airMin}% - ${airMax}% y Temperatura ${tempMin}°C - ${tempMax}°C.`;
    }

    if (v.includes('riego') || v.includes('regar') || v.includes('alerta') || v === 'q_irrigation_alert') {
      if (soilMin !== null && s.soilMoisture < soilMin) {
        return `ALERTA DE RIEGO: El cultivo de ${d.cropType} necesita regarse. La humedad del suelo está en ${fmt(s.soilMoisture)}%, por debajo del mínimo configurado (${soilMin}%).`;
      }
      if (soilMax !== null && s.soilMoisture > soilMax) {
        return `ALERTA DE EXCESO DE HUMEDAD: Evita regar el cultivo de ${d.cropType}. La humedad del suelo es ${fmt(s.soilMoisture)}%, superior al máximo permitido (${soilMax}%).`;
      }
      return `Sin alertas de riego: el cultivo de ${d.cropType} tiene una humedad de suelo óptima (${fmt(s.soilMoisture)}%, rango ${soilMin}% - ${soilMax}%).`;
    }

    if (v.includes('temperatura') || v.includes('calor') || v.includes('aire') || v === 'q_env_status') {
      const tempAlert =
        tempMin !== null && s.ambientTemperature < tempMin
          ? 'por debajo del mínimo ideal'
          : tempMax !== null && s.ambientTemperature > tempMax
          ? 'por encima del máximo ideal'
          : 'dentro del rango óptimo';
      const airAlert =
        airMin !== null && s.airHumidity < airMin
          ? 'baja para este cultivo'
          : airMax !== null && s.airHumidity > airMax
          ? 'alta para este cultivo'
          : 'dentro del rango óptimo';
      return `Condiciones ambientales para ${d.cropType}: temperatura en ${fmt(s.ambientTemperature)} °C (${tempAlert}, ideal ${tempMin}°C - ${tempMax}°C) y humedad del aire en ${fmt(s.airHumidity)} % (${airAlert}, ideal ${airMin}% - ${airMax}%).`;
    }

    if (v.includes('humedad') || v.includes('suelo') || v.includes('tierra') || v === 'q_soil_status') {
      return `La humedad del suelo para ${d.cropType} es de ${fmt(s.soilMoisture)}% (valor ADC: ${s.valorAdc ?? 'N/D'}). Rango de la tabla parametros: ${soilMin}% - ${soilMax}%. Estado: ${d.irrigationAlert.message}.`;
    }

    if (v.includes('resumen') || v.includes('kpi') || v.includes('estadistica') || v === 'q_kpi_summary') {
      return `Resumen de las últimas 24 h en SQL Server (${d.deviceId} - ${d.cropType}): ${d.kpis.totalReadings24h} lecturas guardadas, ${d.kpis.irrigationAlerts24h} alerta(s) de riego y humedad promedio del suelo de ${d.kpis.avgSoil24h != null ? d.kpis.avgSoil24h + '%' : 'sin datos'}.`;
    }

    return `Lecturas reales de ${d.deviceId} (${d.cropType}): suelo ${fmt(s.soilMoisture)}%, aire ${fmt(s.airHumidity)}% y temperatura ${fmt(s.ambientTemperature)}°C. Estado de riego: ${d.irrigationAlert.message}.`;
  }

  window.WatheoApi = {
    getSensorData: () => payload,
    getAllDevices: () => allDevices,
    getCropCatalog: () => cropCatalog,
    getActivePeriod: () => activePeriod,
    setHistoryPeriod,
    fetchParametros,
    selectPlant,
    fetchRegistros,
    getPresetQuestions: () => [
      { id: 'q_irrigation_alert', question: '¿Mi cultivo necesita regarse?', icon: 'ph-warning-circle' },
      { id: 'q_soil_status', question: '¿Cómo está la humedad del suelo?', icon: 'ph-drop-half-bottom' },
      { id: 'q_crop_params', question: '¿Cuáles son los parámetros de mi planta?', icon: 'ph-plant' },
      { id: 'q_env_status', question: '¿Cómo está la humedad del aire y temperatura?', icon: 'ph-thermometer-hot' },
      { id: 'q_kpi_summary', question: 'Resumen de lecturas y alertas (24h)', icon: 'ph-chart-bar' }
    ],
    generateAssistantReply: assistantAnswer
  };

  window.WatheoLiveStatus = {
    get connected() {
      return !lastError && !!payload;
    },
    get error() {
      return lastError;
    },
    get lastFetch() {
      return lastFetchSuccess;
    },
    refresh
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      updateStatus();
      refresh();
    });
  } else {
    updateStatus();
    refresh();
  }

  window.setInterval(refresh, POLL_MS);
})(window);
