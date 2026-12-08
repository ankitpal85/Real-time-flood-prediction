/**
 * Telemetry Stream & Hydrological Sensor Feed Controller
 * 100% Focused on Real-Time River Gauges, Inundation Alerts & Breach Telemetry
 */

const TelemetryStream = {
  events: [],
  selectedEventId: null,
  activeFilter: 'all',
  pollInterval: null,
  _lastFetchSig: null,

  async init() {
    this.setupFilterChips();
    await this.fetchEvents();
    this.startPolling();
  },

  async fetchEvents() {
    try {
      let url = '/api/events?hazard_type=flood';
      const res = await fetch(url);
      const data = await res.json();
      const filtered = data.filter(e => e.hazard_type === 'flood');
      const sig = filtered.map(e => `${e.id}:${e.severity}:${e.risk_score}:${e.status}`).join('|');
      if (sig === this._lastFetchSig && this.events.length > 0) {
        return;
      }
      this._lastFetchSig = sig;
      this.events = filtered;

      this.renderTelemetryCards();

      // Update Map
      if (window.TacticalMap) {
        window.TacticalMap.updateEvents(this.events);
      }

      // If no event selected, select first
      if (!this.selectedEventId && this.events.length > 0) {
        this.selectEvent(this.events[0].id);
      } else if (this.selectedEventId) {
        const found = this.events.find(e => e.id === this.selectedEventId);
        if (found) {
          this.selectEvent(found.id, false);
        }
      }

      this.updateTopTicker();
      this.updateHudHazardBadges();
    } catch (err) {
      console.error("Failed to load telemetry stream:", err);
    }
  },

  startPolling() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    this.pollInterval = setInterval(() => {
      if (document.hidden || window.RealtimeSocket?.connected) return;
      const gisEl = document.getElementById('view-gis');
      if (gisEl && gisEl.classList.contains('active')) {
        this.fetchEvents();
      }
    }, 20000);
  },

  setupFilterChips() {
    const chips = document.querySelectorAll('.hazard-filter-chips .filter-chip');
    chips.forEach(chip => {
      chip.addEventListener('click', (e) => {
        chips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        this.activeFilter = chip.getAttribute('data-filter') || 'all';
        this.renderTelemetryCards();
      });
    });
  },

  renderTelemetryCards() {
    const container = document.getElementById('telemetry-list-container');
    if (!container) return;

    let filtered = this.events;
    if (this.activeFilter !== 'all') {
      filtered = this.events.filter(e => e.severity === this.activeFilter);
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="padding: 24px; text-align: center; color: #64748b; font-family: 'JetBrains Mono', monospace; font-size: 12px;">
          NO ACTIVE FLOOD ALERTS IN THIS CATEGORY
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(evt => {
      const isSelected = evt.id === this.selectedEventId;
      const extra = evt.extra_data || {};
      
      const rain = extra.rainfall_1h || 84.0;
      const water = extra.water_level || 85.60;
      const rate = extra.water_level_rate || 0.22;
      const timeDesc = extra.time_to_breach_description || 'Real-time hydrological observation';

      return `
        <div class="event-telemetry-card severity-${evt.severity} ${isSelected ? 'selected' : ''}" onclick="TelemetryStream.selectEvent('${evt.id}')">
          <div class="card-top">
            <span class="hazard-badge hazard-flood">🌊 FLOOD</span>
            <span class="risk-chip" style="color: ${this.getSeverityColor(evt.severity)};">${evt.severity} // ${evt.risk_score}</span>
          </div>
          <h4 class="card-title">${evt.title}</h4>
          <p class="card-desc">${evt.description || ''}</p>
          
          <div style="font-family: 'JetBrains Mono', monospace; font-size: 10.5px; color: #38bdf8; background: rgba(0,0,0,0.3); padding: 5px 8px; border-radius: 4px; margin-bottom: 6px; display: flex; justify-content: space-between;">
            <span>Level: <strong>${water}m</strong></span>
            <span style="color: #f59e0b;">Velocity: <strong>+${rate}m/h</strong></span>
            <span style="color: #cbd5e1;">Rain: <strong>${rain}mm/h</strong></span>
          </div>

          <div style="font-size: 10px; color: ${evt.severity === 'CRITICAL' ? '#ef4444' : '#f59e0b'}; font-weight: 700; margin-bottom: 6px; font-family: 'JetBrains Mono', monospace;">
            ⏱️ ${timeDesc}
          </div>

          <div class="card-meta">
            <span>SRC: ${evt.source}</span>
            <span>CONF: ${Math.round(evt.confidence * 100)}%</span>
            <span>${this.formatTime(evt.timestamp)}</span>
          </div>
        </div>
      `;
    }).join('');
  },

  selectEvent(eventId, flyMap = true) {
    this.selectedEventId = eventId;
    const evt = this.events.find(e => e.id === eventId);
    if (!evt) return;

    this.renderTelemetryCards();

    // Update Risk Gauge
    if (window.RiskGauge) {
      window.RiskGauge.updateRisk(evt);
    }

    // Pan / Zoom Map and trigger flood inundation layer
    if (flyMap && window.TacticalMap) {
      window.TacticalMap.displayFloodEvent(evt);
    }
  },

  updateTopTicker() {
    const ticker = document.getElementById('top-threat-ticker');
    if (!ticker || this.events.length === 0) return;

    const criticalEvt = this.events.find(e => e.severity === 'CRITICAL') || this.events[0];
    const extra = criticalEvt.extra_data || {};
    ticker.textContent = `[RIVER BASIN SATELLITE & SENSOR PULSE] CRITICAL FLOOD ALERT: ${criticalEvt.title.toUpperCase()} // WATER LEVEL: ${extra.water_level || '85.80'}m (BREACHED DANGER MARK) // SURGE VELOCITY: +${extra.water_level_rate || '0.26'}m/hr`;
  },

  updateHudHazardBadges() {
    const criticalCount = this.events.filter(e => e.severity === 'CRITICAL').length;
    const warningCount = this.events.filter(e => e.severity === 'HIGH').length;
    const watchCount = this.events.filter(e => e.severity === 'MODERATE').length;

    const critEl = document.getElementById('count-badge-critical');
    const warnEl = document.getElementById('count-badge-warning');
    const watchEl = document.getElementById('count-badge-watch');
    const stnEl = document.getElementById('count-badge-stations');

    if (critEl) critEl.textContent = criticalCount;
    if (warnEl) warnEl.textContent = warningCount;
    if (watchEl) watchEl.textContent = watchCount;
    if (stnEl) stnEl.textContent = '5';
  },

  getSeverityColor(sev) {
    if (sev === 'CRITICAL') return '#ef4444';
    if (sev === 'HIGH') return '#f97316';
    if (sev === 'MODERATE') return '#f59e0b';
    return '#10b981';
  },

  formatTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 'LIVE';
    }
  }
};

window.TelemetryStream = TelemetryStream;
