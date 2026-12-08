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

const ROLE_CONFIG = {
  admin: {
    label: 'COMMANDER',
    allowedViews: ['gis', 'flood', 'incidents', 'analytics'],
    defaultView: 'gis',
    defaultName: 'Commander Sarah Vance',
    defaultEmail: 'admin@aegisalert.org'
  },
  citizen: {
    label: 'CITIZEN',
    allowedViews: ['citizen'],
    defaultView: 'citizen',
    defaultName: 'Aarav Sharma',
    defaultEmail: 'citizen@aegisalert.org'
  },
  responder: {
    label: 'RESPONDER',
    allowedViews: ['responder', 'gis'],
    defaultView: 'responder',
    defaultName: 'Capt. Liam Evans (NDRF)',
    defaultEmail: 'responder@aegisalert.org'
  }
};

let activeRoleApplied = null;
let activeUserIdApplied = null;
let _mapTelemetryReady = false;
let _commanderToolsReady = false;

function ensureMapTelemetryReady() {
  if (_mapTelemetryReady) return;
  _mapTelemetryReady = true;
  if (window.TacticalMap) window.TacticalMap.init();
  if (window.RiskGauge) window.RiskGauge.init();
  if (window.TelemetryStream) window.TelemetryStream.init();
}

function ensureCommanderToolsReady() {
  ensureMapTelemetryReady();
  if (_commanderToolsReady) return;
  _commanderToolsReady = true;
  if (window.FloodStudio) window.FloodStudio.init();
  if (window.IncidentMatrix) window.IncidentMatrix.init();
  if (window.SimulationPlayer) window.SimulationPlayer.init();
}

function applyRoleAccess(user) {
  if (!user) {
    document.body.classList.add('unauthenticated');
    activeRoleApplied = null;
    activeUserIdApplied = null;
    return;
  }

  document.body.classList.remove('unauthenticated');
  const role = ROLE_CONFIG[user.role] ? user.role : 'citizen';

  // Toggle role-restricted UI elements
  document.querySelectorAll('[data-roles]').forEach(el => {
    const allowed = (el.getAttribute('data-roles') || '').split(',').map(s => s.trim());
    const canView = allowed.includes(role);
    if (el.dataset.origDisplay === undefined) {
      el.dataset.origDisplay = el.style.display || '';
    }
    el.style.display = canView ? el.dataset.origDisplay : 'none';
  });

  // Switch to role's default portal when role or user changes
  if (activeRoleApplied !== role || activeUserIdApplied !== user.id) {
    activeRoleApplied = role;
    activeUserIdApplied = user.id;

    if (role === 'admin') {
      ensureCommanderToolsReady();
    } else if (role === 'citizen' && window.CitizenPortal) {
      window.CitizenPortal.init();
    } else if (role === 'responder' && window.ResponderPortal) {
      window.ResponderPortal.init();
    }

    switchView(ROLE_CONFIG[role].defaultView, false);
  }
}

// View Switcher (enforces role access)
function switchView(viewName, triggerRefresh = true) {
  const user = window.AuthState?.getUser();
  const role = user?.role || 'citizen';
  const cfg = ROLE_CONFIG[role] || ROLE_CONFIG.citizen;

  if (!cfg.allowedViews.includes(viewName)) {
    showToast(`ACCESS RESTRICTED: ${viewName.toUpperCase()} is restricted to Commander clearance`, 'danger');
    viewName = cfg.defaultView;
  }

  // Update Tab Buttons
  document.querySelectorAll('.nav-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
  });

  // Switch View Container
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });

  // If switched to GIS, lazily init map if needed & invalidate Map size
  if (viewName === 'gis') {
    ensureMapTelemetryReady();
    if (window.TacticalMap && window.TacticalMap.map) {
      setTimeout(() => window.TacticalMap.map.invalidateSize(), 100);
    }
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
  // If switched to Citizen Portal
  if (triggerRefresh && viewName === 'citizen' && window.CitizenPortal) {
    window.CitizenPortal.refreshAll(true);
  }
  // If switched to Responder Portal
  if (triggerRefresh && viewName === 'responder' && window.ResponderPortal) {
    window.ResponderPortal.refreshAll();
  }
}
window.switchView = switchView;

// Select a disaster event from map popup
function selectDisasterEvent(eventId) {
  if (window.TelemetryStream) {
    window.TelemetryStream.selectEvent(eventId);
    window.switchView('gis');
  }
}
window.selectDisasterEvent = selectDisasterEvent;

// Quick Tactical Emergency Actions
async function initiateEvacuation() {
  if (!window.AuthState.isResponder()) {
    showToast("ACCESS RESTRICTED: Requires Incident Commander or Responder Clearance", "danger");
    return;
  }

  const events = window.TelemetryStream?.events || [];
  const selectedId = window.TelemetryStream?.selectedEventId || events[0]?.id || 'EVT-FLD-001';
  const activeEvent = events.find(e => e.id === selectedId) || events[0];

  playTacticalSiren();

  try {
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: selectedId,
        severity: 'CRITICAL',
        latitude: activeEvent?.latitude,
        longitude: activeEvent?.longitude,
        radius_km: activeEvent ? Math.max(Number(activeEvent.affected_radius || 10), 10) : 10,
        message: 'MANDATORY EVACUATION INITIATED BY COMMAND CENTER. PROCEED TO ELEVATED REFUGE SHELTERS.'
      })
    });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      const count = data.notified_count || 0;
      const names = (data.notified_users || []).map(u => `${u.name} (${u.distance_km}km)`).join(', ');
      if (count > 0) {
        showToast(`EVACUATION ADVISORY SENT TO ${count} LOGGED-IN USER(S) IN THIS LOCATION: ${names}`, "danger");
      } else {
        showToast(`ADVISORY LOGGED (${data.radius_km}km RADIUS) — 0 LOGGED-IN USERS CURRENTLY IN THIS LOCATION`, "info");
      }
      if (window.NotificationCenter) {
        window.NotificationCenter.fetchAlerts(false);
      }
    } else {
      showToast(data.error || "Failed to broadcast evacuation advisory", "danger");
    }
  } catch (e) {
    console.error(e);
    showToast("Network error while broadcasting advisory", "danger");
  }
}
window.initiateEvacuation = initiateEvacuation;

async function dispatchTeams() {
  const user = window.AuthState.getUser();
  if (!window.AuthState.isAdmin()) {
    showToast("ACCESS RESTRICTED: Commander authorization required for tactical dispatch", "danger");
    return;
  }

  const events = window.TelemetryStream?.events || [];
  const selectedId = window.TelemetryStream?.selectedEventId || events[0]?.id || 'EVT-FLD-001';
  const directiveText = document.getElementById('advisory-text')?.textContent?.trim();

  playTacticalSiren();

  try {
    const res = await fetch('/api/alerts/dispatch-responders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: selectedId,
        commander_name: user?.name || 'Commander',
        response_team: 'NDRF Unit 4 & Medical Trauma Units',
        message: directiveText && directiveText !== 'Loading tactical directive...'
          ? directiveText
          : 'Mobilize rescue boats, medical trauma units, and evacuation teams to target sector immediately.'
      })
    });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      const count = data.notified_count || 0;
      const names = (data.notified_responders || []).map(r => `${r.name} (${r.distance_km}km)`).join(', ');
      if (count > 0) {
        showToast(`TACTICAL DISPATCH SENT TO ${count} LOGGED-IN RESPONDER(S): ${names}`, "info");
      } else {
        showToast(`DISPATCH LOGGED [${data.incident_id}] — 0 RESPONDERS CURRENTLY LOGGED IN`, "info");
      }
      if (window.IncidentMatrix) {
        window.IncidentMatrix.fetchIncidents();
      }
      switchView('incidents');
    } else {
      showToast(data.error || "Failed to dispatch emergency teams", "danger");
    }
  } catch (e) {
    console.error(e);
    showToast("Network error while dispatching emergency teams", "danger");
  }
}
window.dispatchTeams = dispatchTeams;

function parseCitySelectValue(value) {
  if (!value || !value.includes('|')) return null;
  const [coords, cityName] = value.split('|');
  const [lat, lon] = coords.split(',').map(Number);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
  return { lat, lon, label: cityName };
}

function populateCityDropdown(selectEl) {
  if (!selectEl) return;
  fetch('/api/flood/indian-cities')
    .then(r => r.json())
    .then(data => {
      if (data.status === 'success' && Array.isArray(data.cities)) {
        selectEl.innerHTML = data.cities.map(c =>
          `<option value="${c.lat},${c.lon}|${c.name}">${c.name} (${c.river})</option>`
        ).join('');
      }
    })
    .catch(() => {});
}

function bindGpsLookup(btnEl, defaultText, onSuccess) {
  if (!btnEl) return;
  btnEl.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Geolocation not supported by this browser', 'danger');
      return;
    }
    btnEl.disabled = true;
    btnEl.textContent = 'LOCATING...';
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await onSuccess(pos.coords.latitude, pos.coords.longitude);
        btnEl.disabled = false;
        btnEl.textContent = defaultText;
      },
      () => {
        showToast('GPS permission denied — select your city from dropdown', 'danger');
        btnEl.disabled = false;
        btnEl.textContent = defaultText;
      }
    );
  });
}

// Initialize Entire App on DOM Load
document.addEventListener('DOMContentLoaded', async () => {
  // 1. Initialize Auth & Role-Based Gate
  window.AuthState.init();
  window.AuthState.subscribe((user) => {
    const nameEl = document.getElementById('hud-user-name');
    const roleEl = document.getElementById('hud-user-role');
    const avatarEl = document.getElementById('hud-user-avatar');
    const coordsEl = document.getElementById('auth-coords-display');
    if (user) {
      if (nameEl) nameEl.textContent = user.name;
      if (roleEl) roleEl.textContent = (ROLE_CONFIG[user.role]?.label || user.role).toUpperCase();
      if (avatarEl) avatarEl.textContent = user.name.charAt(0).toUpperCase();
      if (coordsEl) {
        coordsEl.textContent = `Active Location: ${user.location_label || 'Custom'} (${Number(user.latitude).toFixed(4)}, ${Number(user.longitude).toFixed(4)})`;
      }
    } else {
      if (nameEl) nameEl.textContent = 'Guest (Logged Out)';
      if (roleEl) roleEl.textContent = 'LOGIN';
      if (avatarEl) avatarEl.textContent = '?';
      if (coordsEl) coordsEl.textContent = 'Not logged in';
    }
    applyRoleAccess(user);
  });

  // 1b. Wire Role-Based Login & Signup Portal (#login-screen)
  let selectedLoginRole = 'admin';
  let authMode = 'login'; // 'login' | 'signup'
  let loginCustomGps = null;

  const loginCitySelect = document.getElementById('login-city-select');
  const loginGpsBtn = document.getElementById('login-gps-btn');
  const loginForm = document.getElementById('login-portal-form');
  const loginNameGroup = document.getElementById('login-name-group');
  const loginNameInput = document.getElementById('login-name');
  const loginPhoneGroup = document.getElementById('login-phone-group');
  const loginPhoneInput = document.getElementById('login-phone');
  const loginEmailInput = document.getElementById('login-email');
  const loginPasswordInput = document.getElementById('login-password');
  const loginConfirmGroup = document.getElementById('login-confirm-group');
  const loginConfirmInput = document.getElementById('login-confirm-password');
  const loginCoordsHint = document.getElementById('login-coords-hint');
  const loginSubmitBtn = document.getElementById('login-submit-btn');
  const loginErrorMsg = document.getElementById('login-error-msg');

  const showLoginError = (msg) => {
    if (!loginErrorMsg) return;
    if (!msg) {
      loginErrorMsg.style.display = 'none';
      loginErrorMsg.textContent = '';
    } else {
      loginErrorMsg.style.display = 'block';
      loginErrorMsg.textContent = msg;
    }
  };

  const updateLoginHint = () => {
    const cfg = ROLE_CONFIG[selectedLoginRole] || ROLE_CONFIG.admin;
    const loc = loginCustomGps || parseCitySelectValue(loginCitySelect?.value) || { lat: 25.4358, lon: 81.8463, label: 'Prayagraj' };
    if (loginSubmitBtn) {
      loginSubmitBtn.innerHTML = authMode === 'signup'
        ? `CREATE <span>${cfg.label}</span> ACCOUNT &amp; ENTER →`
        : `SIGN IN TO <span>${cfg.label}</span> PORTAL →`;
    }
    if (loginCoordsHint) {
      loginCoordsHint.textContent = authMode === 'signup'
        ? `New ${cfg.label} Account • Location: ${loc.label} (${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)})`
        : `Role: ${cfg.label} • Location: ${loc.label} (${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}) • Demo password: password123`;
    }
  };

  const setAuthMode = (mode) => {
    authMode = mode === 'signup' ? 'signup' : 'login';
    showLoginError('');
    document.querySelectorAll('.auth-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-auth-mode') === authMode);
    });

    const isSignup = authMode === 'signup';
    if (loginNameGroup) loginNameGroup.style.display = isSignup ? 'flex' : 'none';
    if (loginPhoneGroup) loginPhoneGroup.style.display = isSignup ? 'flex' : 'none';
    if (loginConfirmGroup) loginConfirmGroup.style.display = isSignup ? 'flex' : 'none';
    if (loginNameInput) loginNameInput.required = isSignup;
    if (loginConfirmInput) loginConfirmInput.required = isSignup;

    if (isSignup) {
      if (loginNameInput) loginNameInput.value = '';
      if (loginPhoneInput) loginPhoneInput.value = '';
      if (loginEmailInput) loginEmailInput.value = '';
      if (loginPasswordInput) loginPasswordInput.value = '';
      if (loginConfirmInput) loginConfirmInput.value = '';
    } else {
      const cfg = ROLE_CONFIG[selectedLoginRole] || ROLE_CONFIG.admin;
      if (loginEmailInput) loginEmailInput.value = cfg.defaultEmail;
      if (loginPasswordInput) loginPasswordInput.value = 'password123';
    }
    updateLoginHint();
  };

  document.querySelectorAll('.auth-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setAuthMode(btn.getAttribute('data-auth-mode'));
    });
  });

  populateCityDropdown(loginCitySelect);
  if (loginCitySelect) {
    loginCitySelect.addEventListener('change', () => {
      loginCustomGps = null;
      updateLoginHint();
    });
  }

  document.querySelectorAll('.login-role-card').forEach(card => {
    card.addEventListener('click', () => {
      showLoginError('');
      document.querySelectorAll('.login-role-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      selectedLoginRole = card.getAttribute('data-login-role') || 'citizen';
      const cfg = ROLE_CONFIG[selectedLoginRole] || ROLE_CONFIG.citizen;
      if (authMode === 'login') {
        if (loginEmailInput) loginEmailInput.value = cfg.defaultEmail;
        if (loginPasswordInput) loginPasswordInput.value = 'password123';
      }
      updateLoginHint();
    });
  });

  bindGpsLookup(loginGpsBtn, '📍 USE GPS', async (lat, lon) => {
    loginCustomGps = { lat, lon, label: 'Live GPS' };
    updateLoginHint();
    showToast('GPS location captured for login', 'info');
  });

  document.querySelectorAll('.quick-demo-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const demoRole = btn.getAttribute('data-demo-role') || 'citizen';
      const loc = loginCustomGps || parseCitySelectValue(loginCitySelect?.value) || { lat: 25.4358, lon: 81.8463, label: 'Prayagraj' };
      await window.AuthState.setQuickRole(demoRole, loc.lat, loc.lon, loc.label);
      showToast(`DEMO ACCESS: ${ROLE_CONFIG[demoRole].label} (${loc.label})`, 'info');
    });
  });

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      showLoginError('');
      const name = loginNameInput?.value?.trim() || '';
      const email = loginEmailInput?.value?.trim() || '';
      const password = loginPasswordInput?.value || '';
      const confirmPw = loginConfirmInput?.value || '';
      const loc = loginCustomGps || parseCitySelectValue(loginCitySelect?.value) || { lat: 25.4358, lon: 81.8463, label: 'Prayagraj' };

      if (authMode === 'signup') {
        if (password.length < 4) {
          showLoginError('Password must be at least 4 characters.');
          return;
        }
        if (password !== confirmPw) {
          showLoginError('Passwords do not match.');
          return;
        }
        const res = await window.AuthState.signup({
          name,
          email,
          phone: loginPhoneInput?.value?.trim() || '',
          password,
          role: selectedLoginRole,
          latitude: loc.lat,
          longitude: loc.lon,
          label: loc.label
        });
        if (res.success) {
          showToast(`ACCOUNT CREATED: WELCOME ${res.user.name.toUpperCase()} (${ROLE_CONFIG[selectedLoginRole].label})`, 'info');
        } else {
          showLoginError(res.error || 'Signup failed');
        }
      } else {
        const res = await window.AuthState.loginWithPassword({
          email,
          password,
          role: selectedLoginRole,
          latitude: loc.lat,
          longitude: loc.lon,
          label: loc.label
        });
        if (res.success) {
          showToast(`SIGNED IN AS ${ROLE_CONFIG[selectedLoginRole].label}: ${res.user.name}`, 'info');
        } else {
          showLoginError(res.error || 'Login failed');
        }
      }
    });
  }

  // 2. Initialize Navigation Tabs
  document.querySelectorAll('.nav-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.getAttribute('data-view');
      switchView(view);
    });
  });

  // 3. Initialize Notification Center & WebSocket Client
  if (window.NotificationCenter) {
    window.NotificationCenter.init();
  }
  if (window.RealtimeSocket) {
    window.RealtimeSocket.init();
  }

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

  // Globe / Base Map Toggle
  const btn3d = document.getElementById('hud-3d-btn');
  if (btn3d && window.TacticalMap) {
    btn3d.addEventListener('click', () => {
      const mode = window.TacticalMap.toggleBaseMap();
      btn3d.style.background = mode === 'satellite' ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'linear-gradient(135deg, #a855f7, #7c3aed)';
      btn3d.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 2.5C9.79 4.5 8 6.29 8 8.5S9.79 12.5 12 12.5 16 10.71 16 8.5 14.21 4.5 12 4.5m-1 13h-2v-6h2v6zm3-8.94C15.07 7.31 13.9 7 12.5 7s-2.57.31-3.5.84V11h7V6.06z"/></svg> ${mode === 'satellite' ? 'GLOBE: ON' : 'GLOBE VIEW'}`;
      showToast(`SATELLITE GLOBE ${mode === 'satellite' ? 'ACTIVATED' : 'DEACTIVATED'}`, 'info');
    });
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
  const authCitySelect = document.getElementById('auth-city-select');
  const authGpsBtn = document.getElementById('auth-gps-btn');
  const authLogoutBtn = document.getElementById('auth-logout-btn');

  // Populate Auth Modal City Selector
  populateCityDropdown(authCitySelect);
  if (authCitySelect) {
    authCitySelect.addEventListener('change', async () => {
      const loc = parseCitySelectValue(authCitySelect.value);
      if (!loc) return;
      await window.AuthState.setLocation(loc.lat, loc.lon, loc.label);
      showToast(`LOCATION UPDATED TO ${loc.label.toUpperCase()}`, 'info');
    });
  }

  bindGpsLookup(authGpsBtn, '📍 USE MY GPS', async (lat, lon) => {
    await window.AuthState.setLocation(lat, lon, 'Live GPS');
    showToast('GPS LOCATION SYNCED FOR TARGETED ALERTS', 'info');
  });

  if (authLogoutBtn) {
    authLogoutBtn.addEventListener('click', async () => {
      await window.AuthState.logout();
      showToast('LOGGED OUT — RETURNED TO ROLE LOGIN PORTAL', 'info');
      if (authModal) authModal.classList.remove('open');
    });
  }

  if (authForm) {
    authForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('auth-email').value;
      const role = document.getElementById('auth-role-select').value;
      const loc = parseCitySelectValue(authCitySelect?.value);
      await window.AuthState.login(email, 'password123', role, loc?.lat ?? null, loc?.lon ?? null, loc?.label ?? null);
      showToast(`AUTHENTICATED AS ${email.toUpperCase()} (${role.toUpperCase()})`);
      if (authModal) authModal.classList.remove('open');
    });
  }

  console.log("%c[AEGIS COMMAND] Tactical Disaster Alert System Initialized", "color: #10b981; font-weight: bold; font-size: 14px;");
});
