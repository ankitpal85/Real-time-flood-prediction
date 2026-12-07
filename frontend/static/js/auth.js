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

const AuthState = {
  currentUser: {
    id: 1,
    name: "Commander Sarah Vance",
    email: "admin@aegisalert.org",
    role: "admin", // 'admin', 'responder', 'citizen'
    latitude: 25.4358,
    longitude: 81.8463,
    firebase_uid: "admin-demo-uid"
  },
  
  listeners: [],

  init() {
    const saved = localStorage.getItem('aegis_auth_user');
    if (saved) {
      try {
        this.currentUser = JSON.parse(saved);
      } catch (e) {
        console.warn("Using default demo credentials", e);
      }
    }
    this.notify();
  },

  setUser(user) {
    this.currentUser = user;
    localStorage.setItem('aegis_auth_user', JSON.stringify(user));
    this.notify();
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

  async login(email, password, role = 'citizen') {
    try {
      const response = await fetch('/api/auth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email,
          name: email.split('@')[0].toUpperCase(),
          role: role,
          firebase_uid: 'fb_' + Math.random().toString(36).substr(2, 9),
          latitude: 25.4358,
          longitude: 81.8463
        })
      });
      const data = await response.json();
      if (data.status === 'success') {
        this.setUser(data.user);
        return { success: true, user: data.user };
      }
      return { success: false, error: data.error || 'Authentication failed' };
    } catch (err) {
      console.error("Auth error:", err);
      // Fallback local login
      const fallbackUser = {
        id: Math.floor(Math.random() * 1000),
        name: email.split('@')[0],
        email: email,
        role: role,
        latitude: 25.4358,
        longitude: 81.8463
      };
      this.setUser(fallbackUser);
      return { success: true, user: fallbackUser };
    }
  },

  async setQuickRole(role) {
    const rolesMap = {
      'admin': { name: 'Commander Sarah Vance', email: 'admin@aegisalert.org', role: 'admin' },
      'responder': { name: 'Capt. Liam Evans (NDRF)', email: 'responder@aegisalert.org', role: 'responder' },
      'citizen': { name: 'Aarav Sharma (Civilian)', email: 'aarav.sharma@gmail.com', role: 'citizen' }
    };

    const target = rolesMap[role] || rolesMap.citizen;
    await this.login(target.email, 'password123', target.role);
  },

  logout() {
    this.currentUser = null;
    localStorage.removeItem('aegis_auth_user');
    this.notify();
  }
};

window.AuthState = AuthState;
