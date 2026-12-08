/**
 * Real-Time Location-Targeted Notification Center
 * Polls /api/alerts for the currently logged-in user, displays unread badges,
 * triggers live toast + siren + browser push notifications, and allows acknowledgment.
 */

const NotificationCenter = {
  alerts: [],
  knownUnreadIds: new Set(),
  initializedForUserId: null,
  pollTimer: null,
  drawerOpen: false,
  _lastAlertsSig: null,

  init() {
    const bellBtn = document.getElementById('hud-notif-btn');
    const drawer = document.getElementById('notif-drawer');
    const markAllBtn = document.getElementById('notif-mark-all-btn');
    const enableBrowserBtn = document.getElementById('notif-enable-browser-btn');

    if (bellBtn && drawer) {
      bellBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.drawerOpen = !this.drawerOpen;
        drawer.classList.toggle('open', this.drawerOpen);
      });

      document.addEventListener('click', (e) => {
        if (this.drawerOpen && !drawer.contains(e.target) && !bellBtn.contains(e.target)) {
          this.drawerOpen = false;
          drawer.classList.remove('open');
        }
      });
    }

    if (markAllBtn) {
      markAllBtn.addEventListener('click', () => this.acknowledgeAll());
    }

    if (enableBrowserBtn) {
      enableBrowserBtn.addEventListener('click', () => this.requestBrowserPermission());
    }

    // Re-sync whenever user changes (login / role switch / logout)
    if (window.AuthState) {
      window.AuthState.subscribe((user) => {
        this.onUserChange(user);
      });
    }

    this.startPolling();
    this.updateBrowserPermButton();
  },

  onUserChange(user) {
    if (!user || !user.id) {
      this.alerts = [];
      this.knownUnreadIds.clear();
      this.initializedForUserId = null;
      this.render();
      return;
    }

    if (this.initializedForUserId !== user.id) {
      this.initializedForUserId = user.id;
      this.knownUnreadIds.clear();
      this.fetchAlerts(true);
    }
  },

  startPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    // Slow 20s backup sync only when WebSocket is disconnected
    this.pollTimer = setInterval(() => {
      if (!document.hidden && !window.RealtimeSocket?.connected) {
        this.fetchAlerts(false);
      }
    }, 20000);
  },

  onRealtimeAlert(alert) {
    const user = window.AuthState ? window.AuthState.getUser() : null;
    if (!user || !alert || (alert.user_id && String(alert.user_id) !== String(user.id))) {
      return;
    }
    if (this.knownUnreadIds.has(alert.id)) return;

    this.knownUnreadIds.add(alert.id);
    this.alerts = [alert, ...this.alerts.filter(a => a.id !== alert.id)];
    this._lastAlertsSig = this.alerts.map(a => `${a.id}:${a.status}`).join('|') + `@${user.id}`;
    this.notifyNewAlerts([alert]);
    this.render();
  },

  async fetchAlerts(isInitial = false) {
    const user = window.AuthState ? window.AuthState.getUser() : null;
    if (!user || !user.id) return;

    try {
      const res = await fetch(`/api/alerts?user_id=${encodeURIComponent(user.id)}&heartbeat=1`);
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data)) return;

      const sig = data.map(a => `${a.id}:${a.status}`).join('|') + `@${user.id}`;
      if (!isInitial && sig === this._lastAlertsSig) {
        return;
      }
      this._lastAlertsSig = sig;

      this.alerts = data;
      const unread = data.filter(a => a.status === 'UNREAD');

      if (isInitial) {
        unread.forEach(a => this.knownUnreadIds.add(a.id));
      } else {
        const newlyArrived = unread.filter(a => !this.knownUnreadIds.has(a.id));
        if (newlyArrived.length > 0) {
          newlyArrived.forEach(a => this.knownUnreadIds.add(a.id));
          this.notifyNewAlerts(newlyArrived);
        }
      }

      this.render();
    } catch (err) {
      console.warn('Notification polling failed:', err);
    }
  },

  notifyNewAlerts(newAlerts) {
    const latest = newAlerts[0];
    if (window.playAlertSound) {
      window.playAlertSound();
    }
    if (window.showToast) {
      window.showToast(`🚨 ${latest.severity} DISPATCH / ADVISORY: ${latest.message}`, 'danger');
    }

    this.showUrgentBanner(latest);
    this.sendBrowserNotification(latest);

    if (window.AuthState?.getRole() === 'responder' && window.ResponderPortal) {
      window.ResponderPortal.refreshAll();
    } else if (window.AuthState?.getRole() === 'citizen' && window.CitizenPortal) {
      window.CitizenPortal.loadAlertsAndUpdates();
    }
  },

  showUrgentBanner(alert) {
    let banner = document.getElementById('urgent-evac-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'urgent-evac-banner';
      banner.className = 'urgent-evac-banner';
      document.body.appendChild(banner);
    }

    banner.innerHTML = `
      <div class="urgent-banner-content">
        <span class="urgent-badge">🚨 ${alert.severity} ADVISORY</span>
        <span class="urgent-msg">${this.escapeHtml(alert.message)}</span>
      </div>
      <div class="urgent-banner-actions">
        <button class="tactical-btn tactical-btn-secondary" style="padding: 5px 10px; font-size: 11px;" onclick="NotificationCenter.acknowledge('${alert.id}')">ACKNOWLEDGE</button>
        <button class="modal-close-btn" style="position: static; width: 26px; height: 26px;" onclick="document.getElementById('urgent-evac-banner')?.remove()">✕</button>
      </div>
    `;
  },

  sendBrowserNotification(alert) {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      try {
        new Notification(`🚨 AegisAlert ${alert.severity} Advisory`, {
          body: alert.message,
          tag: alert.id,
          requireInteraction: true
        });
      } catch (e) {
        console.warn('Browser notification error:', e);
      }
    }
  },

  async requestBrowserPermission() {
    if (!('Notification' in window)) {
      if (window.showToast) window.showToast('Browser notifications not supported here', 'danger');
      return;
    }
    const perm = await Notification.requestPermission();
    this.updateBrowserPermButton();
    if (perm === 'granted' && window.showToast) {
      window.showToast('Desktop push notifications enabled for your location', 'info');
    }
  },

  updateBrowserPermButton() {
    const btn = document.getElementById('notif-enable-browser-btn');
    if (!btn || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      btn.style.display = 'none';
    } else {
      btn.style.display = 'inline-flex';
    }
  },

  async acknowledge(alertId) {
    try {
      const res = await fetch(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, { method: 'POST' });
      if (res.ok) {
        const banner = document.getElementById('urgent-evac-banner');
        if (banner) banner.remove();
        await this.fetchAlerts(true);
      }
    } catch (err) {
      console.error('Acknowledge failed:', err);
    }
  },

  async acknowledgeAll() {
    const user = window.AuthState ? window.AuthState.getUser() : null;
    if (!user || !user.id) return;
    try {
      const res = await fetch('/api/alerts/acknowledge-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id })
      });
      if (res.ok) {
        const banner = document.getElementById('urgent-evac-banner');
        if (banner) banner.remove();
        await this.fetchAlerts(true);
      }
    } catch (err) {
      console.error('Acknowledge all failed:', err);
    }
  },

  render() {
    const badge = document.getElementById('hud-notif-count');
    const list = document.getElementById('notif-drawer-list');
    const locEl = document.getElementById('notif-user-location');

    const unreadCount = this.alerts.filter(a => a.status === 'UNREAD').length;
    if (badge) {
      badge.textContent = unreadCount;
      badge.style.display = unreadCount > 0 ? 'flex' : 'none';
    }

    const user = window.AuthState ? window.AuthState.getUser() : null;
    if (locEl && user) {
      locEl.textContent = `📍 ${user.location_label || 'Active GPS'} (${Number(user.latitude).toFixed(2)}, ${Number(user.longitude).toFixed(2)})`;
    } else if (locEl) {
      locEl.textContent = 'Not logged in';
    }

    if (!list) return;
    if (!user) {
      list.innerHTML = `<div class="notif-empty">Login to receive location-targeted evacuation advisories.</div>`;
      return;
    }

    if (this.alerts.length === 0) {
      list.innerHTML = `<div class="notif-empty">No advisories for your location yet.</div>`;
      return;
    }

    list.innerHTML = this.alerts.slice(0, 15).map(a => {
      const isUnread = a.status === 'UNREAD';
      const timeStr = this.formatTime(a.created_at);
      return `
        <div class="notif-item ${isUnread ? 'unread' : ''}">
          <div class="notif-item-header">
            <span class="severity-pill pill-${a.severity}" style="font-size: 9px; padding: 2px 6px;">${a.severity}</span>
            <span style="font-size: 10px; color: var(--text-muted); font-family: var(--font-mono);">${timeStr}</span>
          </div>
          <div class="notif-item-msg">${this.escapeHtml(a.message)}</div>
          ${isUnread ? `<button class="notif-ack-btn" onclick="NotificationCenter.acknowledge('${a.id}')">✓ Mark Read</button>` : `<span class="notif-read-tag">✓ Acknowledged</span>`}
        </div>
      `;
    }).join('');
  },

  formatTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'NOW';
    }
  },

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML;
  }
};

window.NotificationCenter = NotificationCenter;
