/**
 * Main Application Orchestrator & View Switcher
 * AegisAlert Tactical Command Center
 */

// Web Audio API Synthesizer for Tactical Siren & Alert Sound
let audioCtx = null;
function playTacticalSiren() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'sawtooth';
    const now = audioCtx.currentTime;
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.3);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + 0.35);
  } catch (e) {
    console.warn("Audio Context init warning:", e);
  }
}
window.playAlertSound = playTacticalSiren;

// Toast Notification Manager
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type === 'danger' ? 'toast-danger' : ''}`;
  toast.innerHTML = `
    <div style="width: 8px; height: 8px; border-radius: 50%; background: ${type === 'danger' ? '#ef4444' : '#10b981'}; box-shadow: 0 0 10px currentColor;"></div>
    <span>${message}</span>
  `;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = 'all 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}
window.showToast = showToast;

// View Switcher
function switchView(viewName) {
  // Update Tab Buttons
  document.querySelectorAll('.nav-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
  });

  // Switch View Container
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });

  // If switched to GIS, invalidate Map size for smooth Leaflet rendering
  if (viewName === 'gis' && window.TacticalMap && window.TacticalMap.map) {
    setTimeout(() => window.TacticalMap.map.invalidateSize(), 100);
  }
  // If switched to Flood
  if (viewName === 'flood' && window.FloodStudio) {
    window.FloodStudio.runPrediction();
  }
  // If switched to Analytics
  if (viewName === 'analytics' && window.EvaluationAnalytics) {
    window.EvaluationAnalytics.fetchMetrics();
  }
  // If switched to Incidents
  if (viewName === 'incidents' && window.IncidentMatrix) {
    window.IncidentMatrix.fetchIncidents();
  }
}
window.switchView = switchView;

// Quick Tactical Emergency Actions
async function initiateEvacuation() {
  const user = window.AuthState.getUser();
  if (!window.AuthState.isResponder()) {
    showToast("ACCESS RESTRICTED: Requires Incident Commander or Responder Clearance", "danger");
    return;
  }

  showToast("BROADCASTING EMERGENCY EVACUATION ADVISORY TO CITIZEN NETWORK", "danger");
  playTacticalSiren();

  try {
    const selectedId = window.TelemetryStream.selectedEventId || 'EVT-2026-001';
    await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: selectedId,
        severity: 'CRITICAL',
        message: 'MANDATORY EVACUATION INITIATED BY COMMAND CENTER. PROCEED TO ELEVATED REFUGE SHELTERS.'
      })
    });
  } catch (e) {
    console.error(e);
  }
}
window.initiateEvacuation = initiateEvacuation;

async function dispatchTeams() {
  const user = window.AuthState.getUser();
  if (!window.AuthState.isResponder()) {
    showToast("ACCESS RESTRICTED: Commander authorization required for tactical dispatch", "danger");
    return;
  }

  showToast("TACTICAL DISPATCH: NDRF Unit 4 & Medical Trauma Units Mobilized", "info");
  playTacticalSiren();
  switchView('incidents');
}
window.dispatchTeams = dispatchTeams;

// Initialize Entire App on DOM Load
document.addEventListener('DOMContentLoaded', async () => {
  // 1. Initialize Auth
  window.AuthState.init();
  window.AuthState.subscribe((user) => {
    const nameEl = document.getElementById('hud-user-name');
    const roleEl = document.getElementById('hud-user-role');
    const avatarEl = document.getElementById('hud-user-avatar');
    if (user) {
      if (nameEl) nameEl.textContent = user.name;
      if (roleEl) roleEl.textContent = user.role.toUpperCase();
      if (avatarEl) avatarEl.textContent = user.name.charAt(0).toUpperCase();
    }
  });

  // 2. Initialize Navigation Tabs
  document.querySelectorAll('.nav-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.getAttribute('data-view');
      switchView(view);
    });
  });

  // 3. Initialize GIS Tactical Map
  window.TacticalMap.init();

  // 4. Initialize Risk Gauge
  window.RiskGauge.init();

  // 5. Initialize Telemetry Stream
  await window.TelemetryStream.init();

  // 6. Initialize Flood Intelligence Studio
  if (window.FloodStudio) {
    window.FloodStudio.init();
  }

  // 7. Initialize Incident Matrix
  window.IncidentMatrix.init();

  // 8. Initialize Simulation Player
  window.SimulationPlayer.init();

  // 9. Modal triggers
  const authModal = document.getElementById('auth-modal');
  const userBadge = document.getElementById('user-profile-badge');
  const authClose = document.getElementById('auth-modal-close');

  if (userBadge && authModal) {
    userBadge.addEventListener('click', () => authModal.classList.add('open'));
  }
  if (authClose && authModal) {
    authClose.addEventListener('click', () => authModal.classList.remove('open'));
  }

  const simModal = document.getElementById('simulation-modal');
  const simTrigger = document.getElementById('hud-sim-btn');
  const simClose = document.getElementById('sim-modal-close');

  if (simTrigger && simModal) {
    simTrigger.addEventListener('click', () => simModal.classList.add('open'));
  }
  if (simClose && simModal) {
    simClose.addEventListener('click', () => simModal.classList.remove('open'));
  }

  // Fast Role Switchers in Modal
  document.querySelectorAll('.fast-role-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const role = btn.getAttribute('data-role');
      await window.AuthState.setQuickRole(role);
      showToast(`SWAPPED ROLE TO: ${role.toUpperCase()}`);
      if (authModal) authModal.classList.remove('open');
    });
  });

  // Auth Form Submit
  const authForm = document.getElementById('auth-form');
  if (authForm) {
    authForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('auth-email').value;
      const role = document.getElementById('auth-role-select').value;
      await window.AuthState.login(email, 'password123', role);
      showToast(`AUTHENTICATED AS ${email.toUpperCase()} (${role.toUpperCase()})`);
      if (authModal) authModal.classList.remove('open');
    });
  }

  console.log("%c[AEGIS COMMAND] Tactical Disaster Alert System Initialized", "color: #10b981; font-weight: bold; font-size: 14px;");
});
