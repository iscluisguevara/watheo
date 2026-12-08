/**
 * ============================================================================
 * WATHEO - Controlador del Dashboard, Alertas y Gráficas (/frontend/js/dashboard.js)
 * ============================================================================
 * 100% conectado a SQL Server (`monitoreo.php`, `historial.php`, `parametros.php`).
 * Sin riego automático: muestra únicamente alertas de riego y parámetros reales.
 */

(function () {
  'use strict';

  let moistureChartInstance = null;
  let temperatureChartInstance = null;

  function updateCardHealthStyles(cardId, badgeId, evaluation) {
    const cardEl = document.getElementById(cardId);
    const badgeEl = document.getElementById(badgeId);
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

  function toggleChartEmptyState(emptyId, hasData, message) {
    const el = document.getElementById(emptyId);
    if (!el) return;
    if (hasData) {
      el.classList.add('is-hidden');
    } else {
      el.textContent = message;
      el.classList.remove('is-hidden');
    }
  }

  function fallbackCanvasChart(canvas, labels, series, minimum, maximum) {
    if (!canvas) return;
    const width = Math.max(320, canvas.clientWidth || 500);
    const height = Math.max(200, canvas.clientHeight || 280);
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (labels.length === 0) return;

    const L = 48, R = 14, T = 28, B = 38;
    ctx.font = '12px sans-serif';
    ctx.strokeStyle = '#e0eae0';
    ctx.fillStyle = '#7a8c7a';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = T + ((height - T - B) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(L, y);
      ctx.lineTo(width - R, y);
      ctx.stroke();
      ctx.fillText(String(Math.round(maximum - ((maximum - minimum) * i) / 4)), 5, y + 4);
    }

    const plotW = width - L - R;
    const plotH = height - T - B;
    series.forEach((item, index) => {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < labels.length; i++) {
        const v = item.values[i];
        if (v == null || !Number.isFinite(v)) {
          started = false;
          continue;
        }
        const x = L + (labels.length === 1 ? plotW / 2 : (i * plotW) / (labels.length - 1));
        const y = T + (1 - (v - minimum) / (maximum - minimum)) * plotH;
        if (started) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        started = true;
      }
      ctx.stroke();
      ctx.fillStyle = item.color;
      ctx.fillRect(L + index * 115, 8, 10, 4);
      ctx.fillText(item.name, L + 14 + index * 115, 14);
    });

    ctx.fillStyle = '#7a8c7a';
    ctx.fillText(labels[0], L, height - 12);
    if (labels.length > 1) ctx.fillText(labels[labels.length - 1], width - 65, height - 12);
  }

  function renderCharts(history) {
    const hasPoints = Array.isArray(history.labels) && history.labels.length > 0;
    const emptyMsg =
      'Aún no hay mediciones almacenadas en SQL Server para el período seleccionado.';

    toggleChartEmptyState('moisture-chart-empty', hasPoints, emptyMsg);
    toggleChartEmptyState('temp-chart-empty', hasPoints, emptyMsg);

    const periodLabelMap = {
      '24h': 'Últimas 24 horas',
      '7d': 'Últimos 7 días',
      '30d': 'Últimos 30 días'
    };
    const periodText = periodLabelMap[history.periodo] || 'Últimas 24 horas';
    const moistureTitleEl = document.getElementById('chart-title-moisture');
    const tempTitleEl = document.getElementById('chart-title-temp');
    if (moistureTitleEl) {
      moistureTitleEl.textContent = `Histórico (${periodText}): Humedad del Suelo vs. Humedad del Aire (%)`;
    }
    if (tempTitleEl) {
      tempTitleEl.textContent = `Histórico (${periodText}): Temperatura Ambiente (°C)`;
    }

    if (typeof window.Chart === 'undefined') {
      fallbackCanvasChart(
        document.getElementById('moistureHistoryChart'),
        history.labels,
        [
          { name: 'Suelo', values: history.soilMoistureSeries, color: '#2D6A4F' },
          { name: 'Aire', values: history.airHumiditySeries, color: '#0077B6' }
        ],
        0,
        100
      );
      const vals = history.ambientTempSeries.filter(v => v !== null && Number.isFinite(v));
      const lo = vals.length ? Math.floor(Math.min(...vals) - 3) : 0;
      const hi = vals.length ? Math.ceil(Math.max(...vals) + 3) : 45;
      fallbackCanvasChart(
        document.getElementById('temperatureHistoryChart'),
        history.labels,
        [{ name: 'Temperatura', values: history.ambientTempSeries, color: '#bb7b3e' }],
        lo,
        hi > lo ? hi : lo + 1
      );
      return;
    }

    const moistureCtx = document.getElementById('moistureHistoryChart');
    const tempCtx = document.getElementById('temperatureHistoryChart');

    if (moistureChartInstance) {
      moistureChartInstance.data.labels = history.labels;
      moistureChartInstance.data.datasets[0].data = history.soilMoistureSeries;
      moistureChartInstance.data.datasets[1].data = history.airHumiditySeries;
      moistureChartInstance.update();
    } else if (moistureCtx) {
      moistureChartInstance = new window.Chart(moistureCtx, {
        type: 'line',
        data: {
          labels: history.labels,
          datasets: [
            {
              label: 'Humedad del Suelo (%)',
              data: history.soilMoistureSeries,
              borderColor: '#2D6A4F',
              backgroundColor: 'rgba(82, 183, 136, 0.22)',
              borderWidth: 3,
              pointBackgroundColor: '#1B4332',
              pointRadius: 3.5,
              fill: true,
              tension: 0.3
            },
            {
              label: 'Humedad del Aire (%)',
              data: history.airHumiditySeries,
              borderColor: '#0077B6',
              backgroundColor: 'rgba(0, 180, 216, 0.1)',
              borderWidth: 2.5,
              borderDash: [5, 5],
              pointBackgroundColor: '#0077B6',
              pointRadius: 3,
              fill: false,
              tension: 0.3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'top',
              labels: {
                font: {
                  family: "'Plus Jakarta Sans', sans-serif",
                  weight: '600'
                }
              }
            }
          },
          scales: {
            y: {
              min: 0,
              max: 100,
              ticks: {
                callback: function (value) {
                  return value + '%';
                }
              }
            }
          }
        }
      });
    }

    if (temperatureChartInstance) {
      temperatureChartInstance.data.labels = history.labels;
      temperatureChartInstance.data.datasets[0].data = history.ambientTempSeries;
      temperatureChartInstance.update();
    } else if (tempCtx) {
      temperatureChartInstance = new window.Chart(tempCtx, {
        type: 'bar',
        data: {
          labels: history.labels,
          datasets: [
            {
              label: 'Temperatura Ambiente (°C)',
              data: history.ambientTempSeries,
              backgroundColor: 'rgba(221, 161, 94, 0.78)',
              borderColor: '#7F4F24',
              borderWidth: 2,
              borderRadius: 8
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'top',
              labels: {
                font: {
                  family: "'Plus Jakarta Sans', sans-serif",
                  weight: '600'
                }
              }
            }
          },
          scales: {
            y: {
              suggestedMin: 10,
              suggestedMax: 40,
              ticks: {
                callback: function (value) {
                  return value + '°C';
                }
              }
            }
          }
        }
      });
    }
  }

  function renderDashboard() {
    window.WatheoUtils.renderPlantSelector('dash-plant-selector', 'dash-plant-feedback');

    const payload = window.WatheoApi.getSensorData();
    if (!payload) return;

    const data = payload.data;
    const thresholds = payload.thresholds;

    // 1. Panel Destacado: Última Lectura + Alerta de Riego + Planta Activa
    document.getElementById('dash-last-reading').textContent =
      window.WatheoUtils.formatDateTime(data.lastReadingISO);
    document.getElementById('dash-plot-info').textContent =
      `${data.plotName} (${data.deviceId}) · Planta: ${data.cropType}`;

    const alertInfo = window.WatheoUtils.buildIrrigationAlertInfo(data, thresholds);
    const alertPanelEl = document.getElementById('dash-featured-panel');
    const alertIconBox = document.getElementById('dash-alert-icon-box');
    const alertIcon = document.getElementById('dash-alert-icon');
    const alertPill = document.getElementById('dash-alert-pill');
    const alertStateText = document.getElementById('dash-alert-state-text');
    const alertTitleEl = document.getElementById('dash-alert-title');
    const alertDetailEl = document.getElementById('dash-alert-detail');

    if (alertPanelEl) {
      alertPanelEl.className = 'featured-control-panel ' + alertInfo.bannerClass;
    }
    if (alertIconBox) {
      alertIconBox.className =
        'featured-icon-lg ' +
        (alertInfo.state === 'needs_water'
          ? 'featured-icon-critical'
          : alertInfo.state === 'excess_water'
          ? 'featured-icon-warning'
          : 'featured-icon-optimal');
    }
    if (alertIcon) {
      alertIcon.className = 'ph-fill ' + alertInfo.iconClass;
    }
    if (alertPill) {
      alertPill.className = 'health-badge ' + alertInfo.badgeClass;
    }
    if (alertStateText) {
      alertStateText.textContent = alertInfo.badgeText;
    }
    if (alertTitleEl) {
      alertTitleEl.textContent = alertInfo.title;
    }
    if (alertDetailEl) {
      alertDetailEl.textContent = alertInfo.detail;
    }

    // 2. Tarjetas de Sensores con Umbrales Reales desde dbo.parametros
    const soilVal = data.sensors.soilMoisture;
    const tempVal = data.sensors.ambientTemperature;
    const airVal = data.sensors.airHumidity;

    const soilEval = window.WatheoUtils.evaluateHealthStatus(soilVal, thresholds.soilMoisture);
    updateCardHealthStyles('dash-card-soil', 'dash-badge-soil', soilEval);
    document.getElementById('dash-val-soil').textContent = soilVal !== null ? soilVal + '%' : '--%';
    document.getElementById('dash-soil-range').textContent = thresholds.soilMoisture
      ? thresholds.soilMoisture.optimalLabel
      : 'Sin parámetro';
    document.getElementById('dash-soil-crop').textContent = 'Cultivo: ' + data.cropType;

    const tempEval = window.WatheoUtils.evaluateHealthStatus(tempVal, thresholds.ambientTemp);
    updateCardHealthStyles('dash-card-temp', 'dash-badge-temp', tempEval);
    document.getElementById('dash-val-temp').textContent = tempVal !== null ? tempVal + '°C' : '--°C';
    document.getElementById('dash-temp-range').textContent = thresholds.ambientTemp
      ? thresholds.ambientTemp.optimalLabel
      : 'Sin parámetro';

    const airEval = window.WatheoUtils.evaluateHealthStatus(airVal, thresholds.airHumidity);
    updateCardHealthStyles('dash-card-air', 'dash-badge-air', airEval);
    document.getElementById('dash-val-air').textContent = airVal !== null ? airVal + '%' : '--%';
    document.getElementById('dash-air-range').textContent = thresholds.airHumidity
      ? thresholds.airHumidity.optimalLabel
      : 'Sin parámetro';

    // 3. Tarjeta 4: KPIs 24h y Valor ADC directo de SQL Server
    const kpiAlerts = data.kpis.irrigationAlerts24h;
    const kpiBadgeEl = document.getElementById('dash-badge-kpi');
    if (kpiBadgeEl) {
      kpiBadgeEl.className = 'health-badge ' + (kpiAlerts > 0 ? 'badge-critical' : 'badge-optimal');
      kpiBadgeEl.innerHTML =
        '<i class="ph-fill ' +
        (kpiAlerts > 0 ? 'ph-warning-octagon' : 'ph-database') +
        '"></i><span>' +
        kpiAlerts +
        (kpiAlerts === 1 ? ' alerta riego' : ' alertas riego') +
        '</span>';
    }
    document.getElementById('dash-val-kpi-avg').textContent =
      data.kpis.avgSoil24h !== null ? data.kpis.avgSoil24h + '%' : '--%';
    document.getElementById('dash-kpi-readings').textContent =
      `Lecturas 24h: ${data.kpis.totalReadings24h}`;
    document.getElementById('dash-kpi-adc').textContent =
      `ADC actual: ${data.sensors.valorAdc !== null ? data.sensors.valorAdc : '--'}`;

    // 4. Mascota Watheo
    const mascotState = window.WatheoUtils.getMascotVisualState(data);
    const mascotBadgeEl = document.getElementById('dash-mascot-badge');
    if (mascotBadgeEl) {
      mascotBadgeEl.className = 'health-badge ' + mascotState.moodBadgeClass;
      mascotBadgeEl.textContent = mascotState.moodTitle;
    }

    const mascotImgEl = document.getElementById('dash-mascot-img');
    if (mascotImgEl) mascotImgEl.src = mascotState.imagePath;

    const mascotTitleEl = document.getElementById('dash-mascot-title');
    if (mascotTitleEl) mascotTitleEl.textContent = mascotState.moodTitle;

    const mascotSpeechEl = document.getElementById('dash-mascot-speech');
    if (mascotSpeechEl) mascotSpeechEl.textContent = mascotState.speechText;

    const fabImgEl = document.getElementById('fab-mascot-img');
    if (fabImgEl) fabImgEl.src = mascotState.imagePath;

    const fabStatusEl = document.getElementById('fab-mascot-status');
    if (fabStatusEl) fabStatusEl.textContent = mascotState.shortStatus;

    // 5. Gráficas Históricas de SQL Server
    renderCharts(data.history);
  }

  function setupEventListeners() {
    const periodSelect = document.getElementById('dash-period-select');
    if (periodSelect) {
      periodSelect.value = window.WatheoApi.getActivePeriod();
      periodSelect.addEventListener('change', function () {
        window.WatheoApi.setHistoryPeriod(periodSelect.value);
      });
    }
  }

  window.addEventListener('watheo:updated', renderDashboard);
  document.addEventListener('DOMContentLoaded', function () {
    setupEventListeners();
    renderDashboard();
  });
})();
