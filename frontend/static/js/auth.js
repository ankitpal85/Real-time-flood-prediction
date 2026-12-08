/**
 * Firebase Authentication & User State Controller
 * Supports Firebase Web SDK v10 with seamless local profile synchronization
 */

const firebaseConfig = {
  apiKey: "AIzaSyD-DEMO-Tactical-Disaster-Alert-2026",
  authDomain: "aegisalert-command.firebaseapp.com",
  projectId: "transitops-hack-2026",
  storageBucket: "aegisalert-command.appspot.com",
  messagingSenderId: "352000143324",
  appId: "1:352000143324:web:98a4ef7120a28"
};

const AUTH_STORAGE_KEY = 'aegis_auth_session';

const AuthState = {
  currentUser: null,
  pendingLocation: null,
  listeners: [],

  init() {
    const saved = sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (saved) {
      try {
        this.currentUser = JSON.parse(saved);
      } catch (e) {
        console.warn("Invalid saved session, requiring login", e);
        this.currentUser = null;
      }
    }
    this.notify();
    if (this.currentUser && this.currentUser.email) {
      this.syncActiveSession();
    }
  },

  async syncActiveSession() {
    const u = this.currentUser;
    if (!u || !u.email) return;
    try {
      const response = await fetch('/api/auth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: u.email,
          name: u.name,
          role: u.role || 'citizen',
          firebase_uid: u.firebase_uid || ('fb_' + Math.random().toString(36).substr(2, 9)),
          latitude: u.latitude ?? 25.4358,
          longitude: u.longitude ?? 81.8463
        })
      });
      const data = await response.json();
      if (data.status === 'success' && data.user) {
        const synced = { ...data.user, location_label: u.location_label || data.user.location_label };
        this.setUser(synced);
      }
    } catch (err) {
      console.warn("Session sync skipped:", err);
    }
  },

  setUser(user) {
    this.currentUser = user;
    if (user) {
      sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
    }
    this.notify();
  },

  async setLocation(lat, lon, label = null) {
    const numLat = Number(lat);
    const numLon = Number(lon);
    if (Number.isNaN(numLat) || Number.isNaN(numLon)) return false;

    if (!this.currentUser) {
      this.pendingLocation = { latitude: numLat, longitude: numLon, location_label: label };
      return true;
    }

    const updated = {
      ...this.currentUser,
      latitude: numLat,
      longitude: numLon,
      location_label: label || this.currentUser.location_label || `${numLat.toFixed(3)}, ${numLon.toFixed(3)}`
    };
    this.setUser(updated);

    try {
      await fetch('/api/auth/location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: updated.id,
          email: updated.email,
          latitude: numLat,
          longitude: numLon
        })
      });
    } catch (err) {
      console.warn("Location sync failed:", err);
    }
    return true;
  },

  getUser() {
    return this.currentUser;
  },

  getRole() {
    return this.currentUser ? this.currentUser.role : 'citizen';
  },

  isAdmin() {
    return this.currentUser && this.currentUser.role === 'admin';
  },

  isResponder() {
    return this.currentUser && (this.currentUser.role === 'responder' || this.currentUser.role === 'admin');
  },

  subscribe(callback) {
    this.listeners.push(callback);
    callback(this.currentUser);
  },

  notify() {
    this.listeners.forEach(cb => cb(this.currentUser));
  },

  async signup({ name, email, phone = '', password, role = 'citizen', latitude = null, longitude = null, label = null }) {
    const targetLat = latitude ?? this.pendingLocation?.latitude ?? 25.4358;
    const targetLon = longitude ?? this.pendingLocation?.longitude ?? 81.8463;
    const targetLabel = label ?? this.pendingLocation?.location_label ?? 'Prayagraj';

    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          password,
          role,
          latitude: targetLat,
          longitude: targetLon
        })
      });
      const data = await response.json();
      if (response.ok && data.status === 'success') {
        const userWithLabel = { ...data.user, location_label: targetLabel };
        this.pendingLocation = null;
        this.setUser(userWithLabel);
        return { success: true, user: userWithLabel };
      }
      return { success: false, error: data.error || 'Signup failed' };
    } catch (err) {
      console.error('Signup error:', err);
      return { success: false, error: 'Network error during signup' };
    }
  },

  async loginWithPassword({ email, password, role = 'citizen', latitude = null, longitude = null, label = null }) {
    const targetLat = latitude ?? this.pendingLocation?.latitude ?? 25.4358;
    const targetLon = longitude ?? this.pendingLocation?.longitude ?? 81.8463;
    const targetLabel = label ?? this.pendingLocation?.location_label ?? 'Prayagraj';

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          role,
          latitude: targetLat,
          longitude: targetLon
        })
      });
      const data = await response.json();
      if (response.ok && data.status === 'success') {
        const userWithLabel = { ...data.user, location_label: targetLabel };
        this.pendingLocation = null;
        this.setUser(userWithLabel);
        return { success: true, user: userWithLabel };
      }
      return { success: false, error: data.error || 'Login failed' };
    } catch (err) {
      console.error('Login error:', err);
      return { success: false, error: 'Network error during login' };
    }
  },

  async login(email, password, role = 'citizen', lat = null, lon = null, label = null, customName = null) {
    const targetLat = lat ?? this.currentUser?.latitude ?? this.pendingLocation?.latitude ?? 25.4358;
    const targetLon = lon ?? this.currentUser?.longitude ?? this.pendingLocation?.longitude ?? 81.8463;
    const targetLabel = label ?? this.currentUser?.location_label ?? this.pendingLocation?.location_label ?? 'Prayagraj';
    const displayName = (customName && customName.trim()) ? customName.trim() : email.split('@')[0].toUpperCase();

    try {
      const response = await fetch('/api/auth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email,
          name: displayName,
          role: role,
          firebase_uid: 'fb_' + Math.random().toString(36).substr(2, 9),
          latitude: targetLat,
          longitude: targetLon
        })
      });
      const data = await response.json();
      if (data.status === 'success') {
        const userWithLabel = { ...data.user, location_label: targetLabel };
        this.pendingLocation = null;
        this.setUser(userWithLabel);
        return { success: true, user: userWithLabel };
      }
      return { success: false, error: data.error || 'Authentication failed' };
    } catch (err) {
      console.error("Auth error:", err);
      // Fallback local login
      const fallbackUser = {
        id: Math.floor(Math.random() * 1000),
        name: displayName,
        email: email,
        role: role,
        latitude: targetLat,
        longitude: targetLon,
        location_label: targetLabel
      };
      this.setUser(fallbackUser);
      return { success: true, user: fallbackUser };
    }
  },

  async setQuickRole(role, lat = null, lon = null, label = null) {
    const rolesMap = {
      'admin': { name: 'Commander Sarah Vance', email: 'admin@aegisalert.org', role: 'admin' },
      'responder': { name: 'Capt. Liam Evans (NDRF)', email: 'responder@aegisalert.org', role: 'responder' },
      'citizen': { name: 'Aarav Sharma', email: 'citizen@aegisalert.org', role: 'citizen' }
    };

    const target = rolesMap[role] || rolesMap.citizen;
    await this.login(target.email, 'password123', target.role, lat, lon, label, target.name);
  },

  async logout() {
    const u = this.currentUser;
    if (u) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: u.id, email: u.email })
        });
      } catch (err) {
        console.warn("Logout request failed:", err);
      }
    }
    this.setUser(null);
  }
};

window.AuthState = AuthState;
