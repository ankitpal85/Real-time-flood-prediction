/**
 * Real-Time WebSocket Client (Flask-SocketIO)
 * Delivers <100ms instant push for Geo-Targeted Alerts, Direct Responder Dispatch,
 * Citizen SOS Distress Calls, and Live Incident/Map Updates.
 */

const RealtimeSocket = {
  socket: null,
  connected: false,

  init() {
    if (typeof window.io !== 'function') {
      console.warn('Socket.IO client unavailable; falling back to HTTP polling.');
      return;
    }
    if (this.socket) return;

    this.socket = window.io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500
    });

    this.socket.on('connect', () => {
      this.connected = true;
      this.registerCurrentUser();
    });

    this.socket.on('disconnect', () => {
      this.connected = false;
    });

    this.socket.on('new_alert', (alert) => {
      if (window.NotificationCenter && alert) {
        window.NotificationCenter.onRealtimeAlert(alert);
      }
    });

    this.socket.on('sos_emergency', (sos) => {
      const role = window.AuthState?.getRole();
      if (role !== 'admin' && role !== 'responder') return;

      if (window.playAlertSound) window.playAlertSound();
      if (window.showToast && sos) {
        window.showToast(
          `🆘 CITIZEN SOS FROM ${sos.citizen_name} (${sos.people_count} stranded): ${sos.note}`,
          'danger'
        );
      }

      if (window.TelemetryStream) {
        window.TelemetryStream.fetchEvents().then(() => {
          if (role === 'admin' && sos?.event_id && window.TacticalMap) {
            window.TelemetryStream.selectEvent(sos.event_id, true);
          }
        });
      }
      if (role === 'responder' && window.ResponderPortal) {
        window.ResponderPortal.refreshAll();
      }
      if (role === 'admin' && window.IncidentMatrix) {
        window.IncidentMatrix.fetchIncidents();
      }
    });

    this.socket.on('events_updated', () => {
      if (window.TelemetryStream) {
        window.TelemetryStream.fetchEvents();
      }
    });

    this.socket.on('incidents_updated', () => {
      const role = window.AuthState?.getRole();
      if (role === 'responder' && window.ResponderPortal) {
        window.ResponderPortal.loadMissions();
      }
      if (role === 'admin' && window.IncidentMatrix) {
        window.IncidentMatrix.fetchIncidents();
      }
    });

    if (window.AuthState) {
      window.AuthState.subscribe(() => {
        this.registerCurrentUser();
      });
    }
  },

  registerCurrentUser() {
    if (!this.socket || !this.connected) return;
    const user = window.AuthState?.getUser();
    if (user && user.id) {
      this.socket.emit('register_user', {
        user_id: user.id,
        role: user.role
      });
    }
  }
};

window.RealtimeSocket = RealtimeSocket;
