/**
 * Flood Intelligence & Real-Time Hydrological Predictor Controller
 * AegisAlert Obsidian Command Design System
 */

const FloodStudio = {
  currentPrediction: null,
  presets: {},
  activeScenarioKey: 'sangam_cloudburst_surge',
  activeScenarioParams: null,
  selectedCity: 'Prayagraj',

  async init() {
    this.setupSliders();
    await this.loadScenarios();
    await this.loadCitySelector();
    this.applyScenario(this.activeScenarioKey);
  },

  async loadCitySelector() {
    const fallbackCities = [
      { name: 'Prayagraj', river: 'Ganga & Yamuna', danger_mark: 84.73 },
      { name: 'Varanasi', river: 'Ganga', danger_mark: 72.50 },
      { name: 'Patna', river: 'Ganga', danger_mark: 50.45 },
      { name: 'Kolkata', river: 'Hooghly', danger_mark: 6.50 },
      { name: 'Guwahati', river: 'Brahmaputra', danger_mark: 51.50 },
      { name: 'Delhi', river: 'Yamuna', danger_mark: 206.00 },
      { name: 'Chennai', river: 'Cooum & Adyar', danger_mark: 2.50 },
      { name: 'Mumbai', river: 'Mithi River', danger_mark: 4.50 },
      { name: 'Bengaluru', river: 'Vrishabhavathi', danger_mark: 2.50 },
      { name: 'Hyderabad', river: 'Musi River', danger_mark: 5.00 },
      { name: 'Ahmedabad', river: 'Sabarmati', danger_mark: 6.00 },
      { name: 'Lucknow', river: 'Gomti', danger_mark: 115.00 },
    ];

    try {
      const res = await fetch('/api/flood/indian-cities');
      const data = await res.json();
      if (data.status === 'success' && data.cities && data.cities.length > 0) {
        this.renderCityOptions(data.cities);
        return;
      }
    } catch (err) {
      console.warn("Could not load cities from API, using fallback:", err);
    }

    // Fallback to hardcoded cities
    this.renderCityOptions(fallbackCities);
  },

  renderCityOptions(cities) {
    const sel = document.getElementById('fld-city-select');
    if (!sel) return;
    sel.innerHTML = cities.map(c =>
      `<option value="${c.name}" ${c.name === 'Prayagraj' ? 'selected' : ''}>${c.name} — ${c.river} (Danger: ${c.danger_mark}m)</option>`
    ).join('');
    this.selectedCity = sel.value || 'Prayagraj';
    if (!sel.dataset.bound) {
      sel.addEventListener('change', (e) => {
        this.selectedCity = e.target.value;
      });
      sel.dataset.bound = '1';
    }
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
      { id: 'fld-danger-mark', unit: ' m', fixed: 2 },
      { id: 'fld-warning-mark', unit: ' m', fixed: 2 },
      { id: 'fld-water-level', unit: ' m', fixed: 2 },
      { id: 'fld-water-rate', unit: ' m/hr', fixed: 2 },
      { id: 'fld-rain-rate', unit: ' mm/h', fixed: 1 },
      { id: 'fld-rain-24h', unit: ' mm', fixed: 0 },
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
    this.activeScenarioParams = { ...p };
    this.setSlider('fld-danger-mark', p.danger_mark, ' m');
    this.setSlider('fld-warning-mark', p.warning_mark, ' m');
    this.setSlider('fld-water-level', p.water_level, ' m');
    this.setSlider('fld-water-rate', p.water_level_rate, ' m/hr');
    this.setSlider('fld-rain-rate', p.rainfall_1h, ' mm/h');
    this.setSlider('fld-rain-24h', p.rainfall_24h, ' mm');
    this.setSlider('fld-forecast-rain', p.forecast_rainfall, ' mm');
    this.setSlider('fld-soil-moist', p.soil_moisture, ' %');
    this.setSlider('fld-discharge', p.dam_discharge_cusecs, ' cusecs');

    this.runPrediction();
  },

  setSlider(id, val, unit) {
    const el = document.getElementById(id);
    const valEl = document.getElementById(`${id}-val`);
    const numVal = Number(val);
    if (el && !Number.isNaN(numVal)) {
      if (el.min !== '' && numVal < Number(el.min)) {
        el.min = Math.max(0, Math.floor(numVal - 5));
      }
      if (el.max !== '' && numVal > Number(el.max)) {
        el.max = Math.ceil(numVal + 5);
      }
      el.value = numVal;
    }
    if (valEl) valEl.textContent = Number(val).toLocaleString() + unit;
  },

  getCurrentPayload() {
    const p = this.activeScenarioParams || {};
    return {
      water_level: parseFloat(document.getElementById('fld-water-level')?.value || p.water_level || 85.6),
      danger_mark: parseFloat(document.getElementById('fld-danger-mark')?.value || p.danger_mark || 84.73),
      warning_mark: parseFloat(document.getElementById('fld-warning-mark')?.value || p.warning_mark || 83.73),
      water_level_rate: parseFloat(document.getElementById('fld-water-rate')?.value || p.water_level_rate || 0.22),
      rainfall_1h: parseFloat(document.getElementById('fld-rain-rate')?.value || p.rainfall_1h || 84.0),
      rainfall_24h: parseFloat(document.getElementById('fld-rain-24h')?.value || p.rainfall_24h || 180.0),
      forecast_rainfall: parseFloat(document.getElementById('fld-forecast-rain')?.value || p.forecast_rainfall || 110.0),
      soil_moisture: parseFloat(document.getElementById('fld-soil-moist')?.value || p.soil_moisture || 92.0),
      dam_discharge_cusecs: parseFloat(document.getElementById('fld-discharge')?.value || p.dam_discharge_cusecs || 350000),
      latitude: parseFloat(document.getElementById('fld-lat')?.value || p.latitude || 25.4285),
      longitude: parseFloat(document.getElementById('fld-lon')?.value || p.longitude || 81.8845)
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
          <span style="position: absolute; right: 8px; top: -14px; font-size: 9px; font-family: var(--font-mono); color: #ef4444; background: rgba(0,0,0,0.7); padding: 0 4px; border-radius: 2px;">DANGER ${dangerMark.toFixed(2)}m</span>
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
      { label: 'River Water Elevation', score: breakdown.water_level_elevation_pts, max: 35, color: '#3b82f6' },
      { label: 'Catchment Rain Intensity', score: breakdown.rainfall_intensity_pts, max: 25, color: '#06b6d4' },
      { label: 'Hydraulic Surge Velocity', score: breakdown.surge_velocity_pts, max: 20, color: '#f59e0b' },
      { label: 'Soil Saturation & Dam Release', score: breakdown.soil_saturation_pts, max: 20, color: '#a855f7' }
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

  async loadLiveData() {
    const btn = document.getElementById('btn-fld-load-live');
    const citySel = document.getElementById('fld-city-select');
    const city = (citySel && citySel.value) || this.selectedCity || 'Prayagraj';
    this.selectedCity = city;

    if (btn) {
      btn.disabled = true;
      btn.textContent = `⏳ FETCHING LIVE ${city.toUpperCase()} DATA...`;
    }

    try {
      const res = await fetch(`/api/flood/live-predict?city=${encodeURIComponent(city)}`);
      const data = await res.json();
      if (data.status === 'success') {
        const pred = data.prediction;
        const srcWeather = data.weather || pred.extra_data || {};
        const w = {
          source: pred.live_weather_source || srcWeather.source || 'unknown',
          api_status: pred.api_status || srcWeather.api_status || 'fallback',
          rainfall_1h: srcWeather.rainfall_1h ?? 0,
          rainfall_24h: srcWeather.rainfall_24h ?? 0,
          temperature_c: srcWeather.temperature_c ?? 0,
          relative_humidity: srcWeather.relative_humidity ?? 0,
          wind_speed_kmh: srcWeather.wind_speed_kmh ?? 0,
          dam_discharge_cusecs: srcWeather.dam_discharge_cusecs ?? 350000,
          soil_moisture: srcWeather.soil_moisture ?? 0,
          forecast_rainfall: srcWeather.forecast_rainfall ?? 0,
          latitude: srcWeather.latitude ?? 25.4285,
          longitude: srcWeather.longitude ?? 81.8845,
        };

        // Update sliders with live values
        try { this.setSlider('fld-water-level', pred.current_water_level_m, ' m'); } catch (e) {}
        try { this.setSlider('fld-water-rate', pred.effective_rate_of_rise_m_hr, ' m/hr'); } catch (e) {}
        try { this.setSlider('fld-rain-rate', w.rainfall_1h || 0, ' mm/h'); } catch (e) {}
        try { this.setSlider('fld-rain-24h', w.rainfall_24h || 0, ' mm'); } catch (e) {}
        try { this.setSlider('fld-forecast-rain', w.forecast_rainfall || 0, ' mm'); } catch (e) {}
        try { this.setSlider('fld-soil-moist', w.soil_moisture || 0, ' %'); } catch (e) {}
        try { this.setSlider('fld-discharge', w.dam_discharge_cusecs || 350000, ' cusecs'); } catch (e) {}
        try { this.setSlider('fld-danger-mark', pred.danger_level_m, ' m'); } catch (e) {}
        try { this.setSlider('fld-warning-mark', pred.warning_level_m, ' m'); } catch (e) {}

        // Update active scenario params with live values
        this.activeScenarioParams = {
          water_level: pred.current_water_level_m,
          danger_mark: pred.danger_level_m,
          warning_mark: pred.warning_level_m,
          water_level_rate: pred.effective_rate_of_rise_m_hr,
          rainfall_1h: w.rainfall_1h || 0,
          rainfall_24h: w.rainfall_24h || 0,
          forecast_rainfall: w.forecast_rainfall || 0,
          soil_moisture: w.soil_moisture || 0,
          dam_discharge_cusecs: w.dam_discharge_cusecs || 350000,
          latitude: w.latitude || 25.4285,
          longitude: w.longitude || 81.8845,
        };

        // Render results
        this.renderPredictionResults(pred);

        // Show source badge
        const srcEl = document.getElementById('fld-live-source');
        if (srcEl) {
          srcEl.textContent = `📍 ${city} | LIVE: ${w.source} (${w.api_status}) | Rain: ${w.rainfall_1h}mm/h`;
          srcEl.style.color = w.api_status === 'live' ? '#10b981' : '#f59e0b';
        }

        // Center map on this city
        if (window.TacticalMap) {
          window.TacticalMap.flyToCoordinates(w.latitude, w.longitude, 11);
        }

        if (window.showToast) {
          window.showToast(`📡 LIVE CLIMATE DATA: ${city} — Rain ${w.rainfall_1h}mm/h, Level ${pred.current_water_level_m}m`, 'info');
        }
      }
    } catch (err) {
      console.error("Live data load failed:", err);
      if (window.showToast) window.showToast("Failed to load live climate data", "danger");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '📡 LOAD LIVE CLIMATE DATA';
      }
    }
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
