/**
 * Flood Intelligence & Real-Time Hydrological Predictor Controller
 * AegisAlert Obsidian Command Design System
 */

const FloodStudio = {
  currentPrediction: null,
  presets: {},
  activeScenarioKey: 'sangam_cloudburst_surge',

  async init() {
    this.setupSliders();
    await this.loadScenarios();
    this.applyScenario(this.activeScenarioKey);
  },

  async loadScenarios() {
    try {
      const res = await fetch('/api/flood/scenarios');
      const data = await res.json();
      if (data.status === 'success') {
        this.presets = data.scenarios;
      }
    } catch (err) {
      console.warn("Could not load scenarios from API, using fallback defaults:", err);
      this.presets = {
        'sangam_cloudburst_surge': {
          params: {
            water_level: 85.80,
            danger_mark: 84.73,
            warning_mark: 83.73,
            water_level_rate: 0.26,
            rainfall_1h: 92.0,
            rainfall_24h: 210.0,
            forecast_rainfall: 130.0,
            soil_moisture: 96.0,
            dam_discharge_cusecs: 460000
          }
        }
      };
    }
  },

  setupSliders() {
    const sliderIds = [
      { id: 'fld-water-level', unit: ' m', fixed: 2 },
      { id: 'fld-water-rate', unit: ' m/hr', fixed: 2 },
      { id: 'fld-rain-rate', unit: ' mm/h', fixed: 1 },
      { id: 'fld-forecast-rain', unit: ' mm', fixed: 0 },
      { id: 'fld-soil-moist', unit: ' %', fixed: 0 },
      { id: 'fld-discharge', unit: ' cusecs', fixed: 0 }
    ];

    sliderIds.forEach(item => {
      const el = document.getElementById(item.id);
      if (el) {
        el.addEventListener('input', () => {
          const valEl = document.getElementById(`${item.id}-val`);
          if (valEl) {
            valEl.textContent = Number(el.value).toLocaleString() + item.unit;
          }
          this.debouncePrediction();
        });
      }
    });
  },

  debounceTimer: null,
  debouncePrediction() {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.runPrediction();
    }, 150);
  },

  applyScenario(key) {
    this.activeScenarioKey = key;
    const scen = this.presets[key];
    if (!scen || !scen.params) return;

    // Highlight active preset button
    document.querySelectorAll('.flood-scenario-chip').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-scen') === key);
    });

    const p = scen.params;
    this.setSlider('fld-water-level', p.water_level, ' m');
    this.setSlider('fld-water-rate', p.water_level_rate, ' m/hr');
    this.setSlider('fld-rain-rate', p.rainfall_1h, ' mm/h');
    this.setSlider('fld-forecast-rain', p.forecast_rainfall, ' mm');
    this.setSlider('fld-soil-moist', p.soil_moisture, ' %');
    this.setSlider('fld-discharge', p.dam_discharge_cusecs, ' cusecs');

    this.runPrediction();
  },

  setSlider(id, val, unit) {
    const el = document.getElementById(id);
    const valEl = document.getElementById(`${id}-val`);
    if (el) el.value = val;
    if (valEl) valEl.textContent = Number(val).toLocaleString() + unit;
  },

  getCurrentPayload() {
    return {
      water_level: parseFloat(document.getElementById('fld-water-level')?.value || 85.6),
      danger_mark: 84.73,
      warning_mark: 83.73,
      water_level_rate: parseFloat(document.getElementById('fld-water-rate')?.value || 0.22),
      rainfall_1h: parseFloat(document.getElementById('fld-rain-rate')?.value || 84.0),
      rainfall_24h: 180.0,
      forecast_rainfall: parseFloat(document.getElementById('fld-forecast-rain')?.value || 110.0),
      soil_moisture: parseFloat(document.getElementById('fld-soil-moist')?.value || 92.0),
      dam_discharge_cusecs: parseFloat(document.getElementById('fld-discharge')?.value || 350000),
      latitude: 25.4285,
      longitude: 81.8845
    };
  },

  async runPrediction() {
    const payload = this.getCurrentPayload();
    try {
      const res = await fetch('/api/flood/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.status === 'success') {
        this.currentPrediction = data;
        this.renderPredictionResults(data);
      }
    } catch (err) {
      console.error("Flood prediction error:", err);
    }
  },

  renderPredictionResults(data) {
    // Risk Score & Severity Pill
    const scoreEl = document.getElementById('fld-risk-score');
    const pillEl = document.getElementById('fld-severity-pill');
    if (scoreEl) scoreEl.textContent = data.risk_score;
    if (pillEl) {
      pillEl.textContent = data.severity;
      pillEl.className = `severity-pill pill-${data.severity}`;
    }

    // Breach Status & Time to Breach
    const breachEl = document.getElementById('fld-breach-status');
    const timeDescEl = document.getElementById('fld-time-breach-desc');
    if (breachEl) {
      if (data.breach_status === 'CURRENTLY_BREACHED') {
        const overBy = (data.current_water_level_m - data.danger_level_m).toFixed(2);
        breachEl.innerHTML = `<span style="color: #ef4444; font-weight: 800;">🚨 BREACHED (+${overBy}m ABOVE DANGER)</span>`;
      } else if (data.breach_status === 'PREDICTED_BREACH') {
        breachEl.innerHTML = `<span style="color: #f97316; font-weight: 800;">⚠️ PREDICTED BREACH IN ${data.time_to_breach_hrs}h</span>`;
      } else {
        breachEl.innerHTML = `<span style="color: #10b981; font-weight: 800;">SAFE / NORMAL CATCHMENT</span>`;
      }
    }
    if (timeDescEl) timeDescEl.textContent = data.time_to_breach_description;

    // Hydrological Stats
    const currWaterEl = document.getElementById('fld-curr-water');
    if (currWaterEl) currWaterEl.textContent = `${data.current_water_level_m.toFixed(2)} m`;

    const surgeRateEl = document.getElementById('fld-surge-rate');
    if (surgeRateEl) surgeRateEl.textContent = `+${data.effective_rate_of_rise_m_hr.toFixed(2)} m/hr`;

    const areaEl = document.getElementById('fld-inundation-area');
    if (areaEl) areaEl.textContent = `~${data.inundation_area_sqkm} km²`;

    const popEl = document.getElementById('fld-pop-affected');
    if (popEl) popEl.textContent = `~${Number(data.estimated_population_affected).toLocaleString()} Citizens`;

    const latencyEl = document.getElementById('fld-ai-latency');
    if (latencyEl) latencyEl.textContent = `${data.inference_time_ms} ms`;

    // Render Multi-Hour Projected Hydrograph Timeline
    this.renderHydrograph(data.hydrograph_projection, data.danger_level_m, data.current_water_level_m);

    // Render Factor Breakdown
    this.renderBreakdown(data.breakdown);

    // Render Action Directives
    const directiveTitle = document.getElementById('fld-directive-title');
    const directiveList = document.getElementById('fld-directive-list');
    const directiveSectors = document.getElementById('fld-directive-sectors');
    
    if (directiveTitle && data.recommended_action) {
      directiveTitle.textContent = data.recommended_action.directive_title;
      directiveTitle.style.color = data.severity === 'CRITICAL' ? '#ef4444' : (data.severity === 'HIGH' ? '#f97316' : '#10b981');
    }
    if (directiveSectors && data.recommended_action) {
      directiveSectors.textContent = `Target Zones: ${data.recommended_action.target_sectors}`;
    }
    if (directiveList && data.recommended_action) {
      directiveList.innerHTML = data.recommended_action.instructions.map(inst => `
        <li style="margin-bottom: 6px; display: flex; gap: 8px; align-items: flex-start;">
          <span style="color: ${data.severity === 'CRITICAL' ? '#ef4444' : '#10b981'};">•</span>
          <span>${inst}</span>
        </li>
      `).join('');
    }
  },

  renderHydrograph(projection, dangerMark, currentLevel) {
    const container = document.getElementById('fld-hydrograph-container');
    if (!container || !projection) return;

    // Find min and max for scaling
    const levels = projection.map(p => p.predicted_level_m).concat([dangerMark, currentLevel]);
    const minLevel = Math.min(...levels) - 0.5;
    const maxLevel = Math.max(...levels) + 0.5;
    const range = maxLevel - minLevel;

    container.innerHTML = `
      <div style="display: flex; justify-content: space-between; font-size: 10px; color: var(--text-muted); margin-bottom: 6px; font-family: var(--font-mono);">
        <span>NOW: ${currentLevel.toFixed(2)}m</span>
        <span style="color: #ef4444; font-weight: 700;">DANGER MARK: ${dangerMark.toFixed(2)}m</span>
        <span>PEAK FORECAST: ${Math.max(...levels).toFixed(2)}m</span>
      </div>
      <div style="display: flex; gap: 8px; align-items: flex-end; height: 110px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 12px 10px 6px 10px; position: relative;">
        <!-- Danger line indicator -->
        <div style="position: absolute; left: 0; right: 0; bottom: ${Math.max(10, Math.min(90, ((dangerMark - minLevel) / range) * 100))}%; border-bottom: 1.5px dashed #ef4444; z-index: 2; pointer-events: none;">
          <span style="position: absolute; right: 8px; top: -14px; font-size: 9px; font-family: var(--font-mono); color: #ef4444; background: rgba(0,0,0,0.7); padding: 0 4px; border-radius: 2px;">DANGER 84.73m</span>
        </div>

        ${projection.map(p => {
          const heightPct = Math.max(15, Math.min(100, ((p.predicted_level_m - minLevel) / range) * 100));
          const isOver = p.predicted_level_m >= dangerMark;
          const barColor = isOver ? '#ef4444' : (p.predicted_level_m >= (dangerMark - 1.0) ? '#f59e0b' : '#3b82f6');
          return `
            <div style="flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end; z-index: 3;" title="${p.hour}: ${p.predicted_level_m}m (${p.severity})">
              <span style="font-size: 9px; font-family: var(--font-mono); font-weight: 700; color: ${barColor}; margin-bottom: 3px;">${p.predicted_level_m}m</span>
              <div style="width: 100%; height: ${heightPct}%; background: linear-gradient(180deg, ${barColor}, rgba(59,130,246,0.2)); border-radius: 3px 3px 0 0; transition: height 0.5s ease; box-shadow: 0 0 6px ${barColor}44;"></div>
              <span style="font-size: 9px; font-family: var(--font-mono); color: var(--text-muted); margin-top: 4px;">${p.hour}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;
  },

  renderBreakdown(breakdown) {
    const container = document.getElementById('fld-breakdown-bars');
    if (!container || !breakdown) return;

    const items = [
      { label: 'River Water Elevation', score: breakdown.water_level_score, max: 35, color: '#3b82f6' },
      { label: 'Catchment Rain Intensity', score: breakdown.rain_score || breakdown.rainfall_intensity_pts, max: 25, color: '#06b6d4' },
      { label: 'Hydraulic Surge Velocity', score: breakdown.rate_of_rise_score || breakdown.surge_velocity_pts, max: 20, color: '#f59e0b' },
      { label: 'Soil Saturation & Dam Release', score: breakdown.soil_forecast_score || breakdown.soil_saturation_pts, max: 20, color: '#a855f7' }
    ];

    container.innerHTML = items.map(item => {
      const score = item.score || 0;
      const pct = Math.min(100, Math.round((score / item.max) * 100));
      return `
        <div style="margin-bottom: 8px;">
          <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 3px;">
            <span style="color: var(--text-secondary);">${item.label}</span>
            <span style="font-family: var(--font-mono); font-weight: 700; color: ${item.color};">${score} / ${item.max} pts</span>
          </div>
          <div style="height: 5px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden;">
            <div style="height: 100%; width: ${pct}%; background: ${item.color}; border-radius: 3px; transition: width 0.5s ease; box-shadow: 0 0 6px ${item.color}66;"></div>
          </div>
        </div>
      `;
    }).join('');
  },

  async triggerRealtimeFloodDetection() {
    const payload = this.getCurrentPayload();
    const btn = document.getElementById('btn-fld-trigger-realtime');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ INGESTING TELEMETRY & RUNNING AI...';
    }

    try {
      const res = await fetch('/api/flood/trigger-realtime', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.status === 'success') {
        // Play Siren & Toast
        if (window.playAlertSound) window.playAlertSound();
        if (window.showToast) {
          window.showToast(`🚨 REAL-TIME FLOOD DETECTED: Water level ${data.event.extra_data.water_level}m breached danger mark! Inundation perimeter mapped.`, 'danger');
        }

        // Switch to GIS Tactical Map view
        if (window.switchView) window.switchView('gis');

        // Focus and render flood event on map
        setTimeout(() => {
          if (window.TacticalMap) {
            window.TacticalMap.displayFloodEvent(data.event);
          }
          if (window.TelemetryStream) {
            window.TelemetryStream.fetchEvents();
          }
        }, 300);
      }
    } catch (err) {
      console.error("Realtime flood trigger failed:", err);
      if (window.showToast) window.showToast("Failed to ingest flood observation", "danger");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>
          🚨 SIMULATE REAL-TIME FLOOD INGESTION & DISPATCH TO MAP
        `;
      }
    }
  }
};

window.FloodStudio = FloodStudio;
