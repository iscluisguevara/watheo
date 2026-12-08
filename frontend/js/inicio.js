/**
 * ============================================================================
 * WATHEO - Controlador de la Vista Principal (/frontend/js/inicio.js)
 * ============================================================================
 * Muestra el resumen real del cultivo desde SQL Server, el selector de planta
 * (Sorgo, Maíz, Naranjo, Caña), las alertas de riego (solo informativas) y
 * los indicadores de sensores evaluados contra `dbo.parametros`.
 */

(function () {
  'use strict';

  function applyCardHealth(cardEl, badgeEl, evaluation) {
    if (!cardEl || !badgeEl) return;

    cardEl.classList.remove(
      'card-health-optimal',
      'card-health-warning',
      'card-health-critical',
      'card-health-neutral'
    );
    cardEl.classList.add(evaluation.cardClass);

    badgeEl.classList.remove('badge-optimal', 'badge-warning', 'badge-critical');
    badgeEl.classList.add(evaluation.badgeClass);
    badgeEl.innerHTML =
      '<i class="ph-fill ' + evaluation.iconClass + '"></i><span>' + evaluation.label + '</span>';
  }

  function renderHomeSummary() {
    window.WatheoUtils.renderPlantSelector('home-plant-selector', 'home-plant-feedback');

    const response = window.WatheoApi.getSensorData();
    if (!response) return;

    const data = response.data;
    const thresholds = response.thresholds;

    // 1. Información general de la parcela, planta activa y última lectura
    const plotNameEl = document.getElementById('home-plot-name');
    const lastReadingEl = document.getElementById('home-last-reading');
    const activeCropEl = document.getElementById('home-active-crop');
    const deviceIdEl = document.getElementById('home-device-id');

    if (plotNameEl) {
      plotNameEl.textContent = data.plotName + ' • Cultivo: ' + data.cropType;
    }
    if (lastReadingEl) {
      lastReadingEl.textContent = window.WatheoUtils.formatDateTime(data.lastReadingISO);
    }
    if (activeCropEl) {
      activeCropEl.textContent = data.cropType;
    }
    if (deviceIdEl) {
      deviceIdEl.textContent = data.deviceId;
    }

    // 2. Banner de Alerta de Riego (solo alertas, sin riego automático)
    const alertInfo = window.WatheoUtils.buildIrrigationAlertInfo(data, thresholds);
    const alertBannerEl = document.getElementById('home-irrigation-alert');
    const alertIconEl = document.getElementById('home-alert-icon');
    const alertBadgeEl = document.getElementById('home-alert-badge');
    const alertTitleEl = document.getElementById('home-alert-title');
    const alertDetailEl = document.getElementById('home-alert-detail');

    if (alertBannerEl) {
      alertBannerEl.className = 'irrigation-alert-banner ' + alertInfo.bannerClass;
    }
    if (alertIconEl) {
      alertIconEl.className = 'ph-fill ' + alertInfo.iconClass;
    }
    if (alertBadgeEl) {
      alertBadgeEl.className = 'health-badge ' + alertInfo.badgeClass;
      alertBadgeEl.textContent = alertInfo.badgeText;
    }
    if (alertTitleEl) {
      alertTitleEl.textContent = alertInfo.title;
    }
    if (alertDetailEl) {
      alertDetailEl.textContent = alertInfo.detail;
    }

    // 3. Estado visual de la mascota Watheo
    const mascotState = window.WatheoUtils.getMascotVisualState(data);
    const mascotImgEl = document.getElementById('home-mascot-img');
    const mascotBadgeEl = document.getElementById('home-mascot-badge');
    const mascotMoodTitleEl = document.getElementById('home-mascot-mood-title');
    const mascotSpeechEl = document.getElementById('home-mascot-speech');

    if (mascotImgEl) mascotImgEl.src = mascotState.imagePath;
    if (mascotBadgeEl) {
      mascotBadgeEl.classList.remove('badge-optimal', 'badge-warning', 'badge-critical');
      mascotBadgeEl.classList.add(mascotState.moodBadgeClass);
    }
    if (mascotMoodTitleEl) mascotMoodTitleEl.textContent = mascotState.moodTitle;
    if (mascotSpeechEl) mascotSpeechEl.textContent = mascotState.speechText;

    const fabImgEl = document.getElementById('fab-mascot-img');
    const fabStatusEl = document.getElementById('fab-mascot-status');
    if (fabImgEl) fabImgEl.src = mascotState.imagePath;
    if (fabStatusEl) fabStatusEl.textContent = mascotState.shortStatus;

    // 4. Tarjetas de sensores evaluadas con parámetros reales de dbo.parametros
    const soilVal = data.sensors.soilMoisture;
    const tempVal = data.sensors.ambientTemperature;
    const airVal = data.sensors.airHumidity;

    const soilEval = window.WatheoUtils.evaluateHealthStatus(soilVal, thresholds.soilMoisture);
    applyCardHealth(
      document.getElementById('home-card-soil'),
      document.getElementById('home-badge-soil'),
      soilEval
    );
    document.getElementById('home-val-soil').textContent = soilVal !== null ? soilVal + '%' : '--%';
    document.getElementById('home-target-soil').textContent = thresholds.soilMoisture
      ? 'Parámetro ' + data.cropType + ': ' + thresholds.soilMoisture.optimalLabel
      : 'Sin parámetro en BD';

    const tempEval = window.WatheoUtils.evaluateHealthStatus(tempVal, thresholds.ambientTemp);
    applyCardHealth(
      document.getElementById('home-card-temp'),
      document.getElementById('home-badge-temp'),
      tempEval
    );
    document.getElementById('home-val-temp').textContent = tempVal !== null ? tempVal + '°C' : '--°C';
    document.getElementById('home-target-temp').textContent = thresholds.ambientTemp
      ? 'Parámetro ' + data.cropType + ': ' + thresholds.ambientTemp.optimalLabel
      : 'Sin parámetro en BD';

    const airEval = window.WatheoUtils.evaluateHealthStatus(airVal, thresholds.airHumidity);
    applyCardHealth(
      document.getElementById('home-card-air'),
      document.getElementById('home-badge-air'),
      airEval
    );
    document.getElementById('home-val-air').textContent = airVal !== null ? airVal + '%' : '--%';
    document.getElementById('home-target-air').textContent = thresholds.airHumidity
      ? 'Parámetro ' + data.cropType + ': ' + thresholds.airHumidity.optimalLabel
      : 'Sin parámetro en BD';

    // 5. Tarjeta KPI de SQL Server (Lecturas y Alertas de Riego en las últimas 24h)
    const kpiReadingsEl = document.getElementById('home-val-kpi-readings');
    const kpiAlertsBadgeEl = document.getElementById('home-badge-kpi-alerts');
    const kpiSubEl = document.getElementById('home-sub-kpi');

    if (kpiReadingsEl) {
      kpiReadingsEl.textContent = String(data.kpis.totalReadings24h);
    }
    if (kpiAlertsBadgeEl) {
      const nAlertas = data.kpis.irrigationAlerts24h;
      kpiAlertsBadgeEl.className =
        'health-badge ' + (nAlertas > 0 ? 'badge-critical' : 'badge-optimal');
      kpiAlertsBadgeEl.innerHTML =
        '<i class="ph-fill ' +
        (nAlertas > 0 ? 'ph-warning-octagon' : 'ph-check-circle') +
        '"></i><span>' +
        nAlertas +
        (nAlertas === 1 ? ' alerta 24h' : ' alertas 24h') +
        '</span>';
    }
    if (kpiSubEl) {
      const avgSoil = data.kpis.avgSoil24h !== null ? data.kpis.avgSoil24h + '%' : '--';
      const adcText = data.sensors.valorAdc !== null ? data.sensors.valorAdc : '--';
      kpiSubEl.textContent = `Promedio suelo 24h: ${avgSoil} · ADC: ${adcText}`;
    }
  }

  window.addEventListener('watheo:updated', renderHomeSummary);
  document.addEventListener('DOMContentLoaded', renderHomeSummary);
})();
