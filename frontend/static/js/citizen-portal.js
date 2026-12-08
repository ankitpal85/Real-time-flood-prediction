/**
 * Citizen Safety & Live Climate Portal
 * Shows real-time weather/climate from API keys, Commander evacuation alerts,
 * safety updates, and nearby emergency shelters/hospitals.
 */

const CitizenPortal = {
  pollTimer: null,
  currentCity: 'Prayagraj',

  async init() {
    const user = window.AuthState?.getUser();
    this.currentCity = user?.location_label || 'Prayagraj';

    this.bindEvents();
    await this.loadCitySelector();
    await this.refreshAll(false);

    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => {
      if (!document.hidden && !window.RealtimeSocket?.connected && window.AuthState?.getRole() === 'citizen') {
        this.loadAlertsAndUpdates();
      }
    }, 20000);
  },

  bindEvents() {
    const sosBtn = document.getElementById('cit-sos-btn');
    if (sosBtn && !sosBtn.dataset.bound) {
      sosBtn.addEventListener('click', () => this.sendSosDistress());
      sosBtn.dataset.bound = '1';
    }
    const sel = document.getElementById('cit-city-select');
    if (sel && !sel.dataset.bound) {
      sel.addEventListener('change', async (e) => {
        const opt = e.target.selectedOptions[0];
        if (!opt) return;
        this.currentCity = opt.value;
        const lat = Number(opt.dataset.lat);
        const lon = Number(opt.dataset.lon);
        if (window.AuthState && !Number.isNaN(lat) && !Number.isNaN(lon)) {
          await window.AuthState.setLocation(lat, lon, this.currentCity);
        }
        await this.refreshAll(true);
      });
      sel.dataset.bound = '1';
    }

    const refreshBtn = document.getElementById('cit-refresh-btn');
    if (refreshBtn && !refreshBtn.dataset.bound) {
      refreshBtn.addEventListener('click', () => this.refreshAll(true));
      refreshBtn.dataset.bound = '1';
    }
  },

  async loadCitySelector() {
    const sel = document.getElementById('cit-city-select');
    if (!sel) return;
    const user = window.AuthState?.getUser();
    try {
      const res = await fetch('/api/flood/indian-cities');
      const data = await res.json();
      if (data.status === 'success' && Array.isArray(data.cities)) {
        const gpsOption = (this.currentCity === 'Live GPS' && user?.latitude && user?.longitude)
          ? `<option value="Live GPS" data-lat="${user.latitude}" data-lon="${user.longitude}" selected>📍 Live GPS (${Number(user.latitude).toFixed(2)}, ${Number(user.longitude).toFixed(2)})</option>`
          : '';
        sel.innerHTML = gpsOption + data.cities.map(c =>
          `<option value="${c.name}" data-lat="${c.lat}" data-lon="${c.lon}" ${c.name === this.currentCity ? 'selected' : ''}>${c.name} — ${c.river}</option>`
        ).join('');
      }
    } catch (err) {
      console.warn('Citizen city list error:', err);
    }
  },

  async refreshAll(manual = false) {
    const btn = document.getElementById('cit-refresh-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ FETCHING LIVE DATA...';
    }
    try {
      await Promise.all([
        this.loadLiveClimate(manual),
        this.loadAlertsAndUpdates(),
        this.loadNearbyShelters()
      ]);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔄 REFRESH LIVE DATA';
      }
    }
  },

  async loadLiveClimate(forceRefresh = false) {
    const user = window.AuthState?.getUser();
    const city = this.currentCity;
    const useCoords = city === 'Live GPS' && user?.latitude && user?.longitude;
    const refreshParam = forceRefresh ? '&refresh=1' : '';
    const url = useCoords
      ? `/api/flood/live-predict?lat=${encodeURIComponent(user.latitude)}&lon=${encodeURIComponent(user.longitude)}${refreshParam}`
      : `/api/flood/live-predict?city=${encodeURIComponent(city)}${refreshParam}`;

    try {
      const res = await fetch(url);
      const data = await res.json();
      if (data.status !== 'success') {
        if (forceRefresh && window.showToast) {
          window.showToast('Could not fetch live climatic data', 'danger');
        }
        return;
      }

      const pred = data.prediction || {};
      const w = data.weather || {};
      const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      this.setText('cit-location-title', `${city}${pred.river ? ' • ' + pred.river : ''}`);
      this.setText('cit-weather-source', `API FEED: ${(w.source || pred.live_weather_source || 'live').toUpperCase()} (${(w.api_status || 'live').toUpperCase()}) • Updated ${timeNow}`);
      this.setText('cit-temp', `${w.temperature_c ?? '--'} °C`);
      this.setText('cit-humidity', `${w.relative_humidity ?? '--'} %`);
      this.setText('cit-wind', `${w.wind_speed_kmh ?? '--'} km/h`);
      this.setText('cit-rain-1h', `${w.rainfall_1h ?? 0} mm/h`);
      this.setText('cit-rain-24h', `${w.rainfall_24h ?? 0} mm`);
      this.setText('cit-water-level', `${Number(pred.current_water_level_m || 0).toFixed(2)} m`);
      this.setText('cit-danger-mark', `Danger: ${Number(pred.danger_level_m || 0).toFixed(2)} m`);
      this.setText('cit-breach-desc', pred.time_to_breach_description || 'Monitoring live catchment telemetry.');

      const statusBadge = document.getElementById('cit-safety-pill');
      if (statusBadge) {
        statusBadge.textContent = pred.severity || 'SAFE';
        statusBadge.className = `severity-pill pill-${pred.severity || 'LOW'}`;
      }

      this.renderSafetyGuidance(pred);

      if (forceRefresh && window.showToast) {
        window.showToast(`📡 LIVE CLIMATE UPDATED (${city}): ${w.temperature_c ?? '--'}°C, Rain ${w.rainfall_1h ?? 0}mm/h, Level ${Number(pred.current_water_level_m || 0).toFixed(2)}m`, 'info');
      }
    } catch (err) {
      console.error('Citizen climate load failed:', err);
      if (forceRefresh && window.showToast) {
        window.showToast('Failed to refresh live climate data', 'danger');
      }
    }
  },

  renderSafetyGuidance(pred) {
    const list = document.getElementById('cit-guidance-list');
    if (!list) return;

    const sev = pred.severity || 'LOW';
    let tips = [
      'Keep mobile devices charged and monitor official AegisAlert notifications.',
      'Avoid walking or driving through flowing water or submerged underpasses.'
    ];
    if (sev === 'CRITICAL' || sev === 'HIGH') {
      tips = [
        'MOVE TO HIGHER GROUND IMMEDIATELY if you reside near riverbanks or low-lying floodplains.',
        'Switch off main electrical supply and gas valves before evacuating your home.',
        'Keep emergency kit ready (drinking water, medicines, ID documents, flashlight).',
        'Follow Commander evacuation directives and proceed to the nearest designated relief shelter below.'
      ];
    } else if (sev === 'MODERATE') {
      tips = [
        'River water level is rising — stay alert for Commander evacuation advisories.',
        'Keep emergency essentials packed and avoid riverbank ghats or low bridges.',
        'Check on elderly neighbors and keep vehicle fuel/charge topped up.'
      ];
    }

    list.innerHTML = tips.map(t => `<li>• ${this.escapeHtml(t)}</li>`).join('');
  },

  async loadAlertsAndUpdates() {
    const user = window.AuthState?.getUser();
    const alertsContainer = document.getElementById('cit-alerts-feed');
    const updatesContainer = document.getElementById('cit-important-updates');

    if (user?.id && alertsContainer) {
      try {
        const res = await fetch(`/api/alerts?user_id=${encodeURIComponent(user.id)}`);
        const alerts = await res.json();
        if (Array.isArray(alerts) && alerts.length > 0) {
          alertsContainer.innerHTML = alerts.slice(0, 8).map(a => `
            <div class="notif-item ${a.status === 'UNREAD' ? 'unread' : ''}">
              <div class="notif-item-header">
                <span class="severity-pill pill-${a.severity}" style="font-size: 9px; padding: 2px 7px;">${a.severity}</span>
                <span style="font-size: 10px; color: var(--text-muted); font-family: var(--font-mono);">${this.formatTime(a.created_at)}</span>
              </div>
              <div class="notif-item-msg">${this.escapeHtml(a.message)}</div>
              ${a.status === 'UNREAD'
                ? `<button class="notif-ack-btn" onclick="CitizenPortal.acknowledgeAlert('${a.id}')">✓ Acknowledge Advisory</button>`
                : `<span class="notif-read-tag">✓ Acknowledged</span>`}
            </div>
          `).join('');
        } else {
          alertsContainer.innerHTML = `<div class="notif-empty">No evacuation alerts issued for your location right now.</div>`;
        }
      } catch (err) {
        console.warn('Citizen alerts load error:', err);
      }
    }

    if (updatesContainer) {
      try {
        const res = await fetch('/api/events?hazard_type=flood');
        const events = await res.json();
        if (Array.isArray(events) && events.length > 0) {
          updatesContainer.innerHTML = events.slice(0, 5).map(evt => {
            const extra = evt.extra_data || {};
            return `
              <div class="portal-update-card">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                  <strong style="font-size: 12.5px; color: var(--text-primary);">${this.escapeHtml(evt.title)}</strong>
                  <span class="severity-pill pill-${evt.severity}" style="font-size: 9px; padding: 2px 6px;">${evt.severity}</span>
                </div>
                <p style="font-size: 11.5px; color: var(--text-secondary); line-height: 1.4; margin-bottom: 6px;">${this.escapeHtml(evt.description || '')}</p>
                <div style="font-family: var(--font-mono); font-size: 10px; color: #38bdf8;">
                  ${extra.time_to_breach_description ? `⏱️ ${this.escapeHtml(extra.time_to_breach_description)}` : 'Active Monitoring Bulletin'}
                </div>
              </div>
            `;
          }).join('');
        }
      } catch (err) {
        console.warn('Citizen updates load error:', err);
      }
    }
  },

  async loadNearbyShelters() {
    const container = document.getElementById('cit-shelters-list');
    if (!container) return;
    const user = window.AuthState?.getUser();
    const lat = user?.latitude ?? 25.4358;
    const lon = user?.longitude ?? 81.8463;

    try {
      const res = await fetch(`/api/flood/facilities?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius_km=30`);
      const data = await res.json();
      const facilities = (data.facilities || []).filter(f => f.type === 'shelter' || f.type === 'hospital');

      if (facilities.length === 0) {
        container.innerHTML = `<div class="notif-empty">Call National Emergency 112 or NDRF Helpline 1078 for nearest relief camp routing.</div>`;
        return;
      }

      container.innerHTML = facilities.map(f => `
        <div class="portal-update-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <strong style="font-size: 12px; color: var(--text-primary);">${f.type === 'hospital' ? '🏥' : '⛺'} ${this.escapeHtml(f.name)}</strong>
            <span style="font-family: var(--font-mono); font-size: 11px; color: var(--neon-emerald); font-weight: 700;">${f.distance_km} km</span>
          </div>
          <div style="font-size: 11px; color: var(--text-secondary); margin-top: 4px;">
            Status: <strong style="color: #38bdf8;">${f.status}</strong>
            ${f.capacity_people ? ` • Capacity: ${f.capacity_people} people` : ''}
            ${f.capacity_beds ? ` • Beds: ${f.capacity_beds}` : ''}
            ${f.phone ? ` • Tel: ${f.phone}` : ''}
          </div>
        </div>
      `).join('');
    } catch (err) {
      console.warn('Shelters load error:', err);
    }
  },

  async sendSosDistress() {
    const btn = document.getElementById('cit-sos-btn');
    const noteInput = document.getElementById('cit-sos-note');
    const peopleSel = document.getElementById('cit-sos-people');
    const statusEl = document.getElementById('cit-sos-status');
    const user = window.AuthState?.getUser() || {};

    const note = (noteInput?.value || '').trim() || 'Stranded by rising floodwater — need immediate rescue!';
    const peopleCount = Number(peopleSel?.value || 1);

    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ ACQUIRING GPS & SENDING SOS...';
    }

    const getQuickCoords = () => new Promise((resolve) => {
      const fallback = { lat: user.latitude ?? 25.4358, lon: user.longitude ?? 81.8463, source: 'Profile Location' };
      if (!navigator.geolocation) {
        resolve(fallback);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, source: 'Live GPS' }),
        () => resolve(fallback),
        { timeout: 3000, maximumAge: 30000 }
      );
    });

    try {
      const coords = await getQuickCoords();
      if (window.AuthState && coords.source === 'Live GPS') {
        await window.AuthState.setLocation(coords.lat, coords.lon, 'Live GPS');
      }

      const res = await fetch('/api/alerts/sos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.id,
          name: user.name || 'Stranded Citizen',
          email: user.email || '',
          phone: user.phone || '',
          latitude: coords.lat,
          longitude: coords.lon,
          people_count: peopleCount,
          note: note
        })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        if (noteInput) noteInput.value = '';
        if (window.playAlertSound) window.playAlertSound();
        if (statusEl) {
          statusEl.textContent = `🆘 SOS DISPATCHED (${data.incident_id}) at ${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)} (${coords.source}) — ${data.notified_count} Commander/Responder(s) alerted.`;
          statusEl.style.color = '#fca5a5';
        }
        if (window.showToast) {
          window.showToast(`🆘 SOS SENT! Rescue ticket ${data.incident_id} pinned on Commander Map & Responder Portal.`, 'danger');
        }
      } else {
        if (window.showToast) window.showToast(data.error || 'Failed to send SOS', 'danger');
      }
    } catch (err) {
      console.error('SOS dispatch error:', err);
      if (window.showToast) window.showToast('Network error sending SOS', 'danger');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🆘 SEND SOS / NEED RESCUE NOW';
      }
    }
  },

  async acknowledgeAlert(alertId) {
    if (window.NotificationCenter) {
      await window.NotificationCenter.acknowledge(alertId);
    } else {
      await fetch(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, { method: 'POST' });
    }
    await this.loadAlertsAndUpdates();
  },

  setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  },

  formatTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'LIVE';
    }
  },

  escapeHtml(text) {
    const d = document.createElement('div');
    d.textContent = text || '';
    return d.innerHTML;
  }
};

window.CitizenPortal = CitizenPortal;
