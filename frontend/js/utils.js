/**
 * ============================================================================
 * WATHEO - Utilidades Compartidas y Selector de Cultivo (/frontend/js/utils.js)
 * ============================================================================
 * Funciones puras y reutilizables para:
 * - Formateo legible de fechas y horas
 * - Evaluación de umbrales desde dbo.parametros (Óptimo / Precaución / Crítico)
 * - Diagnóstico exclusivo de alertas de riego (sin riego automático)
 * - Renderizado compartido del Selector de Planta del Cultivo (Sorgo, Maíz, Naranjo, Caña)
 */

(function (window) {
  'use strict';

  function formatDateTime(isoString) {
    if (!isoString) {
      return 'Sin registro en base de datos';
    }
    const normalized = String(isoString).replace(' ', 'T');
    const dateObj = new Date(normalized);
    if (Number.isNaN(dateObj.getTime())) {
      return String(isoString);
    }

    return new Intl.DateTimeFormat('es-MX', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(dateObj);
  }

  function evaluateHealthStatus(value, rule) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) {
      return {
        level: 'neutral',
        label: 'Sin datos',
        cardClass: 'card-health-neutral',
        badgeClass: 'badge-warning',
        iconClass: 'ph-clock'
      };
    }

    if (!rule) {
      return {
        level: 'optimal',
        label: 'Óptimo',
        cardClass: 'card-health-optimal',
        badgeClass: 'badge-optimal',
        iconClass: 'ph-check-circle'
      };
    }

    if (value <= rule.criticalLow || value >= rule.criticalHigh) {
      return {
        level: 'critical',
        label: value <= rule.criticalLow ? 'Crítico (Bajo)' : 'Crítico (Alto)',
        cardClass: 'card-health-critical',
        badgeClass: 'badge-critical',
        iconClass: 'ph-warning-octagon'
      };
    }

    if (value < rule.optimalMin || value > rule.optimalMax) {
      return {
        level: 'warning',
        label: value < rule.optimalMin ? 'Bajo el rango' : 'Sobre el rango',
        cardClass: 'card-health-warning',
        badgeClass: 'badge-warning',
        iconClass: 'ph-warning'
      };
    }

    return {
      level: 'optimal',
      label: 'Óptimo',
      cardClass: 'card-health-optimal',
      badgeClass: 'badge-optimal',
      iconClass: 'ph-check-circle'
    };
  }

  /**
   * Genera la alerta de riego (solo informativa, sin control automático)
   * basada en los parámetros activos de dbo.parametros.
   */
  function buildIrrigationAlertInfo(data, thresholds) {
    const crop = data.cropType || 'cultivo';
    const soil = data.sensors.soilMoisture;
    const rule = thresholds && thresholds.soilMoisture;

    if (!data.hasReading || soil === null) {
      return {
        state: 'pending',
        bannerClass: 'alert-banner-neutral',
        badgeClass: 'badge-warning',
        badgeText: 'SIN LECTURAS',
        iconClass: 'ph-clock',
        title: 'Esperando lecturas del sensor',
        detail: `Aún no hay mediciones guardadas en SQL Server para ${crop} (${data.deviceId}).`
      };
    }

    if (rule && soil < rule.optimalMin) {
      return {
        state: 'needs_water',
        bannerClass: 'alert-banner-critical',
        badgeClass: 'badge-critical',
        badgeText: 'ALERTA DE RIEGO',
        iconClass: 'ph-warning-octagon',
        title: `¡El cultivo de ${crop} necesita regarse!`,
        detail: `La humedad del suelo registrada es ${soil}%, por debajo del mínimo óptimo de ${rule.optimalMin}% definido para ${crop}.`
      };
    }

    if (rule && soil > rule.optimalMax) {
      return {
        state: 'excess_water',
        bannerClass: 'alert-banner-warning',
        badgeClass: 'badge-warning',
        badgeText: 'EXCESO DE HUMEDAD',
        iconClass: 'ph-warning',
        title: `Exceso de humedad en ${crop}: evitar riego`,
        detail: `La humedad del suelo registrada es ${soil}%, superior al máximo de ${rule.optimalMax}% permitido para ${crop}.`
      };
    }

    return {
      state: 'optimal',
      bannerClass: 'alert-banner-optimal',
      badgeClass: 'badge-optimal',
      badgeText: 'HUMEDAD ÓPTIMA',
      iconClass: 'ph-check-circle',
      title: `Humedad adecuada: ${crop} no requiere riego`,
      detail: rule
        ? `La humedad del suelo (${soil}%) se encuentra dentro del rango ideal (${rule.optimalLabel}) para ${crop}.`
        : `La humedad del suelo registrada es ${soil}%.`
    };
  }

  /**
   * Determina el estado visual de la mascota Watheo según las alertas reales.
   */
  function getMascotVisualState(adaptedData, basePathPrefix) {
    const defaultPrefix =
      (window.WatheoConfig && window.WatheoConfig.frontendPrefix) || '.';
    const prefix = basePathPrefix || defaultPrefix;
    const payload = window.WatheoApi && window.WatheoApi.getSensorData();
    const limits = payload && payload.thresholds && payload.thresholds.soilMoisture;
    const crop = adaptedData.cropType || 'tu cultivo';

    if (!adaptedData.hasReading || adaptedData.sensors.soilMoisture === null) {
      return {
        moodKey: 'waiting',
        moodTitle: 'Esperando lecturas',
        moodBadgeClass: 'badge-warning',
        imagePath: prefix + '/assets/images/mascot-happy.svg',
        shortStatus: 'Sin lecturas recientes',
        speechText: `Aún no recibo mediciones del nodo ${adaptedData.deviceId} en SQL Server para ${crop}.`
      };
    }

    const soil = adaptedData.sensors.soilMoisture;
    const temp = adaptedData.sensors.ambientTemperature;
    const low = limits ? limits.optimalMin : 45;
    const high = limits ? limits.optimalMax : 75;

    if (soil < low) {
      return {
        moodKey: 'thirsty',
        moodTitle: 'El cultivo necesita regarse',
        moodBadgeClass: 'badge-critical',
        imagePath: prefix + '/assets/images/mascot-thirsty.svg',
        shortStatus: `Alerta: necesita riego (${soil}%)`,
        speechText: `¡Alerta de riego! El cultivo de ${crop} registra ${soil}% de humedad en suelo (mínimo: ${low}%). Se recomienda regar. Temperatura actual: ${temp} °C.`
      };
    }

    if (soil > high) {
      return {
        moodKey: 'wet',
        moodTitle: 'Exceso de humedad',
        moodBadgeClass: 'badge-warning',
        imagePath: prefix + '/assets/images/mascot-thirsty.svg',
        shortStatus: `Exceso de humedad (${soil}%)`,
        speechText: `El suelo de ${crop} marca ${soil}%, por encima del máximo recomendado (${high}%). Evita regar hasta que baje el nivel.`
      };
    }

    return {
      moodKey: 'happy',
      moodTitle: 'Humedad óptima',
      moodBadgeClass: 'badge-optimal',
      imagePath: prefix + '/assets/images/mascot-happy.svg',
      shortStatus: `${crop} en rango (${soil}%)`,
      speechText: `¡Todo en orden! El suelo de ${crop} está en ${soil}%, dentro del rango óptimo (${low}% - ${high}%). No requiere riego.`
    };
  }

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getPlantIcon(clavePlanta) {
    switch (String(clavePlanta || '').toLowerCase()) {
      case 'sorgo':
        return 'ph-grains';
      case 'maiz':
        return 'ph-plant';
      case 'naranjo':
        return 'ph-orange-slice';
      case 'cana':
        return 'ph-leaf';
      default:
        return 'ph-flower-tulip';
    }
  }

  /**
   * Renderiza el apartado interactivo de selección de planta del cultivo
   * usando los registros reales de la tabla `dbo.parametros` en SQL Server.
   */
  function renderPlantSelector(containerId, feedbackId) {
    const container = document.getElementById(containerId);
    if (!container || !window.WatheoApi) return;

    const catalog = window.WatheoApi.getCropCatalog();
    const payload = window.WatheoApi.getSensorData();
    const activeKey = payload ? payload.data.plantKey : '';
    const feedbackEl = feedbackId ? document.getElementById(feedbackId) : null;

    if (!Array.isArray(catalog) || catalog.length === 0) {
      container.innerHTML =
        '<div class="plant-selector-empty">Cargando catálogo de plantas desde la tabla dbo.parametros...</div>';
      return;
    }

    container.innerHTML = catalog
      .map(function (planta) {
        const isActive = planta.clave_planta === activeKey;
        const iconClass = getPlantIcon(planta.clave_planta);
        return (
          '<button type="button" class="plant-option-card ' +
          (isActive ? 'is-selected' : '') +
          '" data-plant-key="' +
          escapeHtml(planta.clave_planta) +
          '" aria-pressed="' +
          (isActive ? 'true' : 'false') +
          '">' +
          '<div class="plant-option-top">' +
          '<div class="plant-option-icon"><i class="ph-fill ' + iconClass + '"></i></div>' +
          (isActive
            ? '<span class="health-badge badge-optimal"><i class="ph-fill ph-check-circle"></i> Activo</span>'
            : '<span class="plant-select-pill">Seleccionar</span>') +
          '</div>' +
          '<h3 class="plant-option-name">' + escapeHtml(planta.nombre_planta) + '</h3>' +
          '<p class="plant-option-desc">' + escapeHtml(planta.descripcion) + '</p>' +
          '<div class="plant-params-list">' +
          '<div class="plant-param-row"><span><i class="ph-fill ph-drop-half-bottom"></i> Humedad Suelo</span><strong>' +
          escapeHtml(planta.humedad_suelo_minima) + '% – ' + escapeHtml(planta.humedad_suelo_maxima) + '%</strong></div>' +
          '<div class="plant-param-row"><span><i class="ph-fill ph-wind"></i> Humedad Aire</span><strong>' +
          escapeHtml(planta.humedad_aire_minima) + '% – ' + escapeHtml(planta.humedad_aire_maxima) + '%</strong></div>' +
          '<div class="plant-param-row"><span><i class="ph-fill ph-thermometer-hot"></i> Temperatura</span><strong>' +
          escapeHtml(planta.temperatura_aire_minima) + '°C – ' + escapeHtml(planta.temperatura_aire_maxima) + '°C</strong></div>' +
          '</div>' +
          '</button>'
        );
      })
      .join('');

    container.querySelectorAll('.plant-option-card').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const clave = btn.getAttribute('data-plant-key');
        if (!clave || clave === activeKey) return;

        container.classList.add('is-loading');
        if (feedbackEl) {
          feedbackEl.textContent = 'Actualizando parámetros del cultivo en SQL Server...';
          feedbackEl.className = 'plant-selector-feedback feedback-info';
        }

        try {
          const res = await window.WatheoApi.selectPlant(clave);
          const nombre = (res && res.planta_activa && res.planta_activa.nombre_planta) || clave;
          if (feedbackEl) {
            feedbackEl.textContent = `✓ Cultivo cambiado a ${nombre}. Todas las alertas y gráficas se actualizaron con dbo.parametros.`;
            feedbackEl.className = 'plant-selector-feedback feedback-ok';
          }
        } catch (err) {
          if (feedbackEl) {
            feedbackEl.textContent = 'Error al guardar el cultivo en la base de datos: ' + (err.message || 'desconocido');
            feedbackEl.className = 'plant-selector-feedback feedback-error';
          }
        } finally {
          container.classList.remove('is-loading');
        }
      });
    });
  }

  window.WatheoUtils = {
    formatDateTime,
    evaluateHealthStatus,
    buildIrrigationAlertInfo,
    getMascotVisualState,
    renderPlantSelector,
    escapeHtml
  };
})(window);
