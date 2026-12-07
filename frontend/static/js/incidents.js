/**
 * Incident Response Management Controller (Admin & Responders)
 */

const IncidentMatrix = {
  incidents: [],
  activeStatusFilter: 'all',

  async init() {
    await this.fetchIncidents();
  },

  async fetchIncidents() {
    try {
      let url = '/api/incidents';
      if (this.activeStatusFilter !== 'all') {
        url += `?status=${this.activeStatusFilter}`;
      }
      const res = await fetch(url);
      const data = await res.json();
      this.incidents = data;
      this.renderIncidents();
    } catch (err) {
      console.error("Failed to load incidents:", err);
    }
  },

  renderIncidents() {
    const container = document.getElementById('incidents-grid-container');
    if (!container) return;

    if (this.incidents.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1/-1; padding: 40px; text-align: center; color: #64748b; font-family: 'JetBrains Mono', monospace;">
          NO ACTIVE INCIDENTS UNDER THIS FILTER
        </div>
      `;
      return;
    }

    container.innerHTML = this.incidents.map(inc => {
      const actions = inc.actions || [];
      const priorityColor = inc.priority === 'CRITICAL' ? '#ef4444' : (inc.priority === 'HIGH' ? '#f97316' : '#10b981');

      return `
        <div class="incident-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span class="incident-status-tag status-${inc.status}">${inc.status.replace(/_/g, ' ')}</span>
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; color: ${priorityColor};">
              PRIORITY: ${inc.priority}
            </span>
          </div>

          <div>
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 10px; color: #94a3b8;">${inc.id} // ${inc.event_id}</span>
            <h3 style="font-size: 14px; font-weight: 700; color: #fff; margin-top: 2px;">${inc.event_title}</h3>
          </div>

          <div style="display: flex; justify-content: space-between; font-size: 12px; color: #94a3b8;">
            <span>Verified: <strong style="color: #fff;">${inc.verified_by || 'Auto-System'}</strong></span>
            <span>Team: <strong style="color: #38bdf8;">${inc.response_team || 'Unassigned'}</strong></span>
          </div>

          <div class="action-log-timeline">
            ${actions.length === 0 ? '<div style="color: #64748b;">No action logs recorded.</div>' : ''}
            ${actions.map(a => `
              <div class="timeline-entry">
                <span class="time">${this.formatLogTime(a.time)}</span>
                <span><strong style="color: #e2e8f0;">${a.author}:</strong> ${a.text}</span>
              </div>
            `).join('')}
          </div>

          <!-- Action Controls for Authorized Roles -->
          <div style="display: flex; gap: 6px; margin-top: 4px;">
            <select id="status-sel-${inc.id}" class="tactical-input" style="flex: 1; padding: 6px 8px; font-size: 11px;">
              <option value="UNDER_REVIEW" ${inc.status === 'UNDER_REVIEW' ? 'selected' : ''}>Under Review</option>
              <option value="VERIFIED" ${inc.status === 'VERIFIED' ? 'selected' : ''}>Verified</option>
              <option value="ASSIGNED" ${inc.status === 'ASSIGNED' ? 'selected' : ''}>Assigned</option>
              <option value="RESOLVED" ${inc.status === 'RESOLVED' ? 'selected' : ''}>Resolved</option>
              <option value="CLOSED" ${inc.status === 'CLOSED' ? 'selected' : ''}>Closed</option>
            </select>
            
            <button onclick="IncidentMatrix.quickUpdate('${inc.id}')" class="tactical-btn tactical-btn-primary" style="padding: 6px 12px; font-size: 11px;">
              UPDATE
            </button>
          </div>

          <div style="display: flex; gap: 6px;">
            <input type="text" id="action-note-${inc.id}" placeholder="Log response action..." class="tactical-input" style="flex: 1; padding: 6px 8px; font-size: 11px;">
            <button onclick="IncidentMatrix.logActionNote('${inc.id}')" class="tactical-btn tactical-btn-secondary" style="padding: 6px 10px; font-size: 11px;">
              ADD NOTE
            </button>
          </div>
        </div>
      `;
    }).join('');
  },

  async quickUpdate(incId) {
    const sel = document.getElementById(`status-sel-${incId}`);
    if (!sel) return;

    const user = window.AuthState ? window.AuthState.getUser() : null;
    const author = user ? user.name : 'Commander';

    try {
      const res = await fetch(`/api/incidents/${incId}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: sel.value,
          author: author,
          action_note: `Status updated to ${sel.value} by ${author}`
        })
      });
      const data = await res.json();
      if (data.status === 'success') {
        window.showToast(`INCIDENT ${incId} STATUS UPDATED TO ${sel.value}`);
        this.fetchIncidents();
      }
    } catch (err) {
      console.error("Update incident failed:", err);
    }
  },

  async logActionNote(incId) {
    const input = document.getElementById(`action-note-${incId}`);
    if (!input || !input.value.trim()) return;

    const user = window.AuthState ? window.AuthState.getUser() : null;
    const author = user ? user.name : 'Commander';
    const note = input.value.trim();

    try {
      const res = await fetch(`/api/incidents/${incId}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          author: author,
          action_note: note
        })
      });
      const data = await res.json();
      if (data.status === 'success') {
        input.value = '';
        window.showToast(`RESPONSE NOTE ADDED TO ${incId}`);
        this.fetchIncidents();
      }
    } catch (err) {
      console.error("Add note failed:", err);
    }
  },

  formatLogTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '--:--';
    }
  }
};

window.IncidentMatrix = IncidentMatrix;
