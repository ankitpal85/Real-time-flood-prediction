/**
 * Field Responder & Rescue Operations Portal
 * Provides responders with exact emergency locations, distance/coordinates,
 * step-by-step tactical "what to do" checklists, commander dispatch orders,
 * and live field status reporting.
 */

const ResponderPortal = {
  missions: [],
  pollTimer: null,
  draftNotes: {},
  _lastMissionsSig: null,

  async init() {
    await this.refreshAll();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => {
      if (!document.hidden && !window.RealtimeSocket?.connected && window.AuthState?.getRole() === 'responder') {
        this.refreshAll();
      }
    }, 20000);
  },

  async refreshAll() {
    await Promise.all([
      this.loadMissions(),
      this.loadDispatchAlerts(),
      this.loadRescueFacilities()
    ]);
  },

  async loadMissions() {
    const user = window.AuthState?.getUser();
    const lat = user?.latitude ?? 25.4358;
    const lon = user?.longitude ?? 81.8463;

    try {
      const res = await fetch(`/api/incidents?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
      const data = await res.json();
      if (!Array.isArray(data)) return;

      const sig = data.map(m => `${m.id}:${m.status}:${m.priority}:${(m.actions || []).length}:${m.distance_km ?? ''}`).join('|');
      if (sig === this._lastMissionsSig && this.missions.length > 0) {
        return;
      }
      this._lastMissionsSig = sig;
      this.missions = data;
      this.renderMissions();
    } catch (err) {
      console.error('Responder missions load failed:', err);
    }
  },

  renderMissions() {
    const container = document.getElementById('resp-missions-container');
    if (!container) return;

    // Preserve any in-progress draft notes and active focus before re-rendering
    const activeEl = document.activeElement;
    const focusedId = (activeEl && activeEl.id && activeEl.id.startsWith('resp-note-')) ? activeEl.id : null;
    const selStart = focusedId ? activeEl.selectionStart : null;
    const selEnd = focusedId ? activeEl.selectionEnd : null;
    container.querySelectorAll('input[id^="resp-note-"]').forEach(inp => {
      const mId = inp.id.replace('resp-note-', '');
      this.draftNotes[mId] = inp.value;
    });

    const active = this.missions.filter(m => m.status !== 'CLOSED');
    const critical = active.filter(m => m.priority === 'CRITICAL' || m.severity === 'CRITICAL');
    const distances = active.map(m => m.distance_km).filter(d => typeof d === 'number');
    const nearest = distances.length ? `${Math.min(...distances)} km` : '--';

    this.setText('resp-kpi-active', active.length);
    this.setText('resp-kpi-critical', critical.length);
    this.setText('resp-kpi-nearest', nearest);

    if (active.length === 0) {
      container.innerHTML = `<div class="notif-empty">No active emergency deployments at this time.</div>`;
      return;
    }

    container.innerHTML = active.map(m => {
      const directive = m.recommended_action || {};
      const instructions = directive.instructions || ['Proceed to target coordinates and coordinate with local civil authorities.'];
      const extra = m.extra_data || {};
      const actions = Array.isArray(m.actions) ? m.actions.slice(-3) : [];
      const sev = m.severity || m.priority || 'HIGH';

      return `
        <div class="resp-mission-card severity-${sev}">
          <div class="resp-mission-header">
            <div>
              <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 4px;">
                <span class="severity-pill pill-${sev}" style="font-size: 10px;">${sev} PRIORITY</span>
                <span class="incident-status-tag status-${m.status}">${m.status}</span>
                <span style="font-family: var(--font-mono); font-size: 10.5px; color: var(--text-muted);">${m.id}</span>
              </div>
              <h3 style="font-size: 15px; font-weight: 800; color: var(--text-primary);">${this.escapeHtml(m.event_title || 'Emergency Flood Deployment')}</h3>
            </div>
            <button class="tactical-btn tactical-btn-secondary" style="padding: 6px 12px; font-size: 11px;" onclick="ResponderPortal.focusOnMap('${m.event_id}', ${m.latitude}, ${m.longitude})">
              📍 VIEW ON MAP
            </button>
          </div>

          <div class="resp-location-box">
            <div>
              <span class="resp-meta-label">TARGET LOCATION & SECTORS</span>
              <div class="resp-meta-val" style="color: #38bdf8;">${this.escapeHtml(directive.target_sectors || 'Primary Floodplain Sector')}</div>
            </div>
            <div>
              <span class="resp-meta-label">GPS COORDINATES</span>
              <div class="resp-meta-val">${Number(m.latitude).toFixed(4)}, ${Number(m.longitude).toFixed(4)}</div>
            </div>
            <div>
              <span class="resp-meta-label">DISTANCE / RADIUS</span>
              <div class="resp-meta-val" style="color: #f59e0b;">${m.distance_km != null ? m.distance_km + ' km away' : 'In Basin'} • ${m.affected_radius || 5} km zone</div>
            </div>
            <div>
              <span class="resp-meta-label">WATER LEVEL / IMPACT</span>
              <div class="resp-meta-val" style="color: #ef4444;">${extra.water_level ? `${extra.water_level}m (Danger: ${extra.danger_mark || '--'}m)` : `Risk ${m.risk_score}/100`}</div>
            </div>
          </div>

          <div class="resp-action-checklist">
            <div style="font-size: 11.5px; font-weight: 800; color: #f59e0b; margin-bottom: 6px; text-transform: uppercase;">
              ⚡ WHAT TO DO: ${this.escapeHtml(directive.directive_title || 'IMMEDIATE FIELD RESPONSE')}
            </div>
            <ul style="list-style: none; display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: #e2e8f0;">
              ${instructions.map((step, idx) => `<li><strong style="color: var(--neon-emerald); font-family: var(--font-mono);">${idx + 1}.</strong> ${this.escapeHtml(step)}</li>`).join('')}
            </ul>
            ${(directive.safe_shelters && directive.safe_shelters.length)
              ? `<div style="margin-top: 8px; font-size: 11px; color: #38bdf8;">🏕️ Route Evacuees To: <strong>${this.escapeHtml(directive.safe_shelters.join(', '))}</strong></div>`
              : ''}
          </div>

          <div class="resp-field-controls">
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
              <button class="tactical-btn tactical-btn-secondary" style="padding: 6px 10px; font-size: 11px;" onclick="ResponderPortal.updateStatus('${m.id}', 'ASSIGNED', 'Unit mobilized & en route to coordinates.')">🚓 EN ROUTE</button>
              <button class="tactical-btn tactical-btn-primary" style="padding: 6px 10px; font-size: 11px;" onclick="ResponderPortal.updateStatus('${m.id}', 'VERIFIED', 'Unit arrived on scene — active rescue & evacuation underway.')">🛟 ON SCENE</button>
              <button class="tactical-btn tactical-btn-secondary" style="padding: 6px 10px; font-size: 11px; border-color: var(--neon-emerald); color: var(--neon-emerald);" onclick="ResponderPortal.updateStatus('${m.id}', 'RESOLVED', 'Sector stabilized and civilians evacuated safely.')">✅ RESOLVE</button>
            </div>
            <div style="display: flex; gap: 8px; margin-top: 8px;">
              <input type="text" id="resp-note-${m.id}" value="${this.escapeHtml(this.draftNotes[m.id] || '')}" oninput="ResponderPortal.draftNotes['${m.id}']=this.value" onkeydown="if(event.key==='Enter'){event.preventDefault();ResponderPortal.sendFieldNote('${m.id}');}" class="tactical-input" style="flex: 1; padding: 7px 10px; font-size: 12px;" placeholder="Log field situation report (boats deployed, road status, medical need)...">
              <button class="tactical-btn tactical-btn-primary" style="padding: 7px 12px; font-size: 11px;" onclick="ResponderPortal.sendFieldNote('${m.id}')">LOG REPORT</button>
            </div>
          </div>

          ${actions.length ? `
            <div class="action-log-timeline" style="margin-top: 4px;">
              ${actions.map(act => `
                <div class="timeline-entry">
                  <span class="time">${this.formatTime(act.time)}</span>
                  <span style="color: var(--text-secondary);"><strong style="color: var(--text-primary);">${this.escapeHtml(act.author || 'HQ')}:</strong> ${this.escapeHtml(act.text)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    if (focusedId) {
      const restored = document.getElementById(focusedId);
      if (restored) {
        restored.focus();
        if (selStart != null && selEnd != null) {
          try { restored.setSelectionRange(selStart, selEnd); } catch (e) {}
        }
      }
    }
  },

  async updateStatus(incidentId, status, note) {
    const user = window.AuthState?.getUser();
    try {
      const res = await fetch(`/api/incidents/${encodeURIComponent(incidentId)}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: status,
          action_note: note,
          author: user?.name || 'Field Responder'
        })
      });
      if (res.ok) {
        if (window.showToast) window.showToast(`MISSION ${incidentId} UPDATED: ${status}`, 'info');
        await this.loadMissions();
      }
    } catch (err) {
      console.error('Status update failed:', err);
    }
  },

  async sendFieldNote(incidentId) {
    const input = document.getElementById(`resp-note-${incidentId}`);
    const note = (input?.value ?? this.draftNotes[incidentId] ?? '').trim();
    if (!note) return;
    delete this.draftNotes[incidentId];
    if (input) input.value = '';
    await this.updateStatus(incidentId, null, note);
  },

  focusOnMap(eventId, lat, lon) {
    if (window.switchView) window.switchView('gis');
    setTimeout(() => {
      if (window.TelemetryStream && eventId) {
        window.TelemetryStream.selectEvent(eventId, true);
      } else if (window.TacticalMap && lat != null && lon != null) {
        window.TacticalMap.flyToCoordinates(lat, lon, 13);
      }
    }, 150);
  },

  async loadDispatchAlerts() {
    const user = window.AuthState?.getUser();
    const container = document.getElementById('resp-dispatch-alerts');
    if (!container || !user?.id) return;

    try {
      const res = await fetch(`/api/alerts?user_id=${encodeURIComponent(user.id)}`);
      const alerts = await res.json();
      const unread = Array.isArray(alerts) ? alerts.filter(a => a.status === 'UNREAD').length : 0;
      this.setText('resp-kpi-alerts', unread);

      if (!Array.isArray(alerts) || alerts.length === 0) {
        container.innerHTML = `<div class="notif-empty">No dispatch alerts for your coordinates yet.</div>`;
        return;
      }

      container.innerHTML = alerts.slice(0, 6).map(a => `
        <div class="notif-item ${a.status === 'UNREAD' ? 'unread' : ''}">
          <div class="notif-item-header">
            <span class="severity-pill pill-${a.severity}" style="font-size: 9px; padding: 2px 6px;">${a.severity}</span>
            <span style="font-size: 10px; color: var(--text-muted); font-family: var(--font-mono);">${this.formatTime(a.created_at)}</span>
          </div>
          <div class="notif-item-msg">${this.escapeHtml(a.message)}</div>
          ${a.status === 'UNREAD'
            ? `<button class="notif-ack-btn" onclick="ResponderPortal.acknowledgeAlert('${a.id}')">✓ Acknowledge Order</button>`
            : `<span class="notif-read-tag">✓ Acknowledged</span>`}
        </div>
      `).join('');
    } catch (err) {
      console.warn('Dispatch alerts load error:', err);
    }
  },

  async loadRescueFacilities() {
    const container = document.getElementById('resp-facilities-list');
    if (!container) return;
    const user = window.AuthState?.getUser();
    const lat = user?.latitude ?? 25.4358;
    const lon = user?.longitude ?? 81.8463;

    try {
      const res = await fetch(`/api/flood/facilities?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius_km=30`);
      const data = await res.json();
      const facilities = data.facilities || [];
      container.innerHTML = facilities.map(f => `
        <div class="portal-update-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <strong style="font-size: 12px; color: var(--text-primary);">${this.escapeHtml(f.name)}</strong>
            <span style="font-family: var(--font-mono); font-size: 11px; color: #38bdf8;">${f.distance_km} km</span>
          </div>
          <div style="font-size: 10.5px; color: var(--text-secondary); margin-top: 3px;">
            Type: ${f.type.toUpperCase()} • Status: <strong style="color: var(--neon-emerald);">${f.status}</strong>
            ${f.zodiac_boats ? ` • Boats: ${f.zodiac_boats}, Divers: ${f.divers_on_duty}` : ''}
            ${f.units_available ? ` • Units: ${f.units_available}` : ''}
          </div>
        </div>
      `).join('');
    } catch (err) {
      console.warn('Facilities load error:', err);
    }
  },

  async acknowledgeAlert(alertId) {
    if (window.NotificationCenter) {
      await window.NotificationCenter.acknowledge(alertId);
    } else {
      await fetch(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, { method: 'POST' });
    }
    await this.loadDispatchAlerts();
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

window.ResponderPortal = ResponderPortal;
