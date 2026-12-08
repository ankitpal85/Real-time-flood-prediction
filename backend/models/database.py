import sqlite3
import json
import os
from datetime import datetime
from werkzeug.security import generate_password_hash

DB_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'disaster_system.db')

def get_db_connection():
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute("PRAGMA temp_store=MEMORY")
    return conn

def init_db():
    conn = get_db_connection()
    cursor = conn.cursor()

    # Users Table (Synced with Firebase Auth & local profiles)
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firebase_uid TEXT UNIQUE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT,
        password_hash TEXT,
        role TEXT DEFAULT 'citizen', -- 'citizen', 'responder', 'admin'
        latitude REAL DEFAULT 25.4358,
        longitude REAL DEFAULT 81.8463,
        is_logged_in INTEGER DEFAULT 0,
        last_active TEXT,
        created_at TEXT NOT NULL
    )
    ''')

    # Migrate existing users table safely if needed
    cursor.execute("PRAGMA table_info(users)")
    existing_cols = {row[1] for row in cursor.fetchall()}
    if 'phone' not in existing_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN phone TEXT")
    if 'password_hash' not in existing_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")
    if 'is_logged_in' not in existing_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN is_logged_in INTEGER DEFAULT 0")
    if 'last_active' not in existing_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN last_active TEXT")

    # Ensure demo accounts have a default password hash ('password123')
    demo_emails = ('admin@aegisalert.org', 'responder@aegisalert.org', 'citizen@aegisalert.org')
    cursor.execute(
        "SELECT id FROM users WHERE email IN (?, ?, ?) AND password_hash IS NULL",
        demo_emails,
    )
    if cursor.fetchall():
        default_hash = generate_password_hash('password123')
        cursor.execute(
            "UPDATE users SET password_hash = ? WHERE email IN (?, ?, ?) AND password_hash IS NULL",
            (default_hash, *demo_emails),
        )

    # Sensors Table (IoT ESP32 gauges / monitoring stations)
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS sensors (
        id TEXT PRIMARY KEY,
        sensor_type TEXT NOT NULL, -- 'flood_gauge', 'seismic_node', 'thermal_detector', 'soil_inclinometer'
        location_name TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        status TEXT DEFAULT 'ONLINE', -- 'ONLINE', 'STALE', 'OFFLINE'
        last_seen TEXT NOT NULL
    )
    ''')

    # Observations Table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sensor_id TEXT,
        source TEXT NOT NULL, -- 'sensor', 'weather_api', 'usgs_feed', 'satellite_cv'
        timestamp TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        variable_name TEXT NOT NULL,
        value REAL NOT NULL,
        unit TEXT NOT NULL,
        quality_status TEXT DEFAULT 'VALID', -- 'VALID', 'STALE', 'UNCERTAIN', 'REJECTED'
        confidence REAL DEFAULT 1.0
    )
    ''')

    # Disaster Events Table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS disaster_events (
        id TEXT PRIMARY KEY,
        hazard_type TEXT NOT NULL, -- 'flood', 'earthquake', 'wildfire', 'landslide'
        title TEXT NOT NULL,
        description TEXT,
        timestamp TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        risk_score REAL NOT NULL,
        severity TEXT NOT NULL, -- 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'
        source TEXT NOT NULL,
        confidence REAL NOT NULL,
        status TEXT DEFAULT 'ACTIVE', -- 'ACTIVE', 'MONITORING', 'RESOLVED', 'CLOSED'
        affected_radius REAL DEFAULT 5.0, -- km
        extra_data TEXT -- JSON string for hazard-specific parameters
    )
    ''')

    # Alerts Table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        user_id INTEGER,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        channel TEXT DEFAULT 'WEB',
        status TEXT DEFAULT 'UNREAD', -- 'UNREAD', 'ACKNOWLEDGED', 'ESCALATED'
        created_at TEXT NOT NULL,
        acknowledged_at TEXT,
        FOREIGN KEY(event_id) REFERENCES disaster_events(id)
    )
    ''')

    # Incidents Table (Response Management)
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS incidents (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        verified_by TEXT,
        response_team TEXT,
        status TEXT DEFAULT 'NEW', -- 'NEW', 'UNDER_REVIEW', 'VERIFIED', 'ASSIGNED', 'RESOLVED', 'CLOSED'
        priority TEXT DEFAULT 'HIGH',
        actions TEXT, -- JSON array string of action logs
        created_at TEXT NOT NULL,
        closed_at TEXT,
        FOREIGN KEY(event_id) REFERENCES disaster_events(id)
    )
    ''')

    # Model Runs Table (Evaluation & Traceability)
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS model_runs (
        id TEXT PRIMARY KEY,
        model_name TEXT NOT NULL,
        model_version TEXT NOT NULL,
        input_reference TEXT,
        prediction TEXT NOT NULL,
        confidence REAL NOT NULL,
        inference_time_ms REAL NOT NULL,
        created_at TEXT NOT NULL
    )
    ''')

    # Performance indexes for fast queries & real-time polling
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_alerts_user_status ON alerts(user_id, status, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_events_hazard_risk ON disaster_events(hazard_type, risk_score DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_incidents_event_status ON incidents(event_id, status)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_logged_in ON users(is_logged_in)")

    conn.commit()
    seed_initial_data(conn)
    conn.close()

def seed_initial_data(conn):
    cursor = conn.cursor()
    
    # Check if data already exists
    cursor.execute("SELECT COUNT(*) FROM disaster_events")
    if cursor.fetchone()[0] > 0:
        return

    now = datetime.utcnow().isoformat()

    # Initial Users
    cursor.execute('''
    INSERT OR IGNORE INTO users (firebase_uid, name, email, role, latitude, longitude, created_at)
    VALUES 
    ('admin-demo-uid', 'Commander Sarah Vance', 'admin@aegisalert.org', 'admin', 25.4358, 81.8463, ?),
    ('responder-demo-uid', 'Capt. Liam Evans (NDRF Unit 4)', 'responder@aegisalert.org', 'responder', 25.4420, 81.8550, ?),
    ('citizen-demo-uid', 'Aarav Sharma', 'citizen@aegisalert.org', 'citizen', 25.4500, 81.8600, ?)
    ''', (now, now, now))

    # Initial IoT Flood Gauges & Basin Telemetry Nodes
    sensors = [
        ('SENS-FL-01', 'flood_gauge', 'Ganga Sangam Confluence Sentinel Station', 25.4285, 81.8845, 'ONLINE', now),
        ('SENS-FL-02', 'flood_gauge', 'Phaphamau Upstream Bridge Telemetry Node', 25.5120, 81.8540, 'ONLINE', now),
        ('SENS-FL-03', 'flood_gauge', 'Naini Yamuna Railway Gauge Station', 25.4180, 81.8560, 'ONLINE', now),
        ('SENS-FL-04', 'flood_gauge', 'Chhatnag Downstream Catchment Outfall', 25.4050, 81.9320, 'ONLINE', now),
        ('SENS-FL-05', 'flood_gauge', 'Daraganj Sluice Gate Drainage Sensor', 25.4390, 81.8720, 'ONLINE', now)
    ]
    cursor.executemany('''
    INSERT OR IGNORE INTO sensors (id, sensor_type, location_name, latitude, longitude, status, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', sensors)

    # Initial Active Flood Events
    initial_events = [
        (
            'EVT-FLD-001', 'flood',
            'Ganga Sangam Monsoon Flash Flood Surge & Inundation',
            'Severe catchment precipitation (92mm/h) causing rapid water rise at +0.26m/hr. Danger level (84.73m) breached by +1.07m at 85.80m.',
            now, 25.4285, 81.8845, 95.8, 'CRITICAL', 'Hydrological_Sensor_IoT_AI', 0.96, 'ACTIVE', 6.8,
            json.dumps({
                'rainfall_1h': 92.0,
                'rainfall_24h': 210.0,
                'water_level': 85.80,
                'water_level_rate': 0.26,
                'danger_mark': 84.73,
                'soil_moisture': 96.0,
                'forecast_rainfall': 130.0,
                'time_to_breach_hrs': 0.0,
                'time_to_breach_description': 'Danger mark already breached by +1.07m'
            })
        ),
        (
            'EVT-FLD-002', 'flood',
            'Yamuna Barrage Gate Release - Imminent Surge Warning',
            'Upstream barrage opens 14 spillway gates (380k cfs). Current level 84.40m is 35cm below danger mark; AI predicts overtopping in 2.1 hours.',
            now, 25.4180, 81.8560, 78.5, 'HIGH', 'Dam_Inflow_Early_Warning_AI', 0.94, 'ACTIVE', 4.5,
            json.dumps({
                'rainfall_1h': 45.0,
                'rainfall_24h': 110.0,
                'water_level': 84.40,
                'water_level_rate': 0.18,
                'danger_mark': 84.75,
                'soil_moisture': 84.0,
                'forecast_rainfall': 85.0,
                'time_to_breach_hrs': 2.1,
                'time_to_breach_description': 'Predicted to cross danger mark in 2.1 hours'
            })
        ),
        (
            'EVT-FLD-003', 'flood',
            'Urban Lowland Stormwater Flash Inundation',
            'Localized cloudburst (78mm/h) overwhelms stormwater pumping capacity. Waterlogging depths up to 1.2m across major arterial intersections.',
            now, 25.4480, 81.8580, 74.0, 'HIGH', 'Urban_Doppler_Radar_Sentinel', 0.91, 'ACTIVE', 3.6,
            json.dumps({
                'rainfall_1h': 78.0,
                'rainfall_24h': 140.0,
                'water_level': 84.85,
                'water_level_rate': 0.14,
                'danger_mark': 84.50,
                'soil_moisture': 90.0,
                'forecast_rainfall': 90.0,
                'time_to_breach_hrs': 0.0,
                'time_to_breach_description': 'Stormwater drainage capacity exceeded'
            })
        ),
        (
            'EVT-FLD-004', 'flood',
            'Phaphamau Floodplain River Rise Watch',
            'Catchment runoff from upstream districts swells northern channel. Water level reaches 84.20m (Warning Mark: 83.50m).',
            now, 25.5120, 81.8540, 56.2, 'MODERATE', 'River_Gauge_Telemetry_Network', 0.88, 'ACTIVE', 3.2,
            json.dumps({
                'rainfall_1h': 35.0,
                'rainfall_24h': 75.0,
                'water_level': 84.20,
                'water_level_rate': 0.08,
                'danger_mark': 84.50,
                'soil_moisture': 76.0,
                'forecast_rainfall': 60.0,
                'time_to_breach_hrs': 3.8,
                'time_to_breach_description': 'Predicted to cross danger mark in 3.8 hours'
            })
        )
    ]
    cursor.executemany('''
    INSERT OR IGNORE INTO disaster_events (id, hazard_type, title, description, timestamp, latitude, longitude, risk_score, severity, source, confidence, status, affected_radius, extra_data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', initial_events)

    # Initial Flood Alerts
    alerts = [
        ('ALT-FLD-001', 'EVT-FLD-001', 3, 'CRITICAL', 'STAGE IV MANDATORY EVACUATION: Ganga river @ Sangam has breached danger mark by +1.07m. Move immediately to Sector 4 High-Ground Shelter Alpha.', 'WEB', 'UNREAD', now, None),
        ('ALT-FLD-002', 'EVT-FLD-002', 3, 'HIGH', 'STAGE III FLOOD WARNING: Yamuna dam release wave approaching Naini sector. Vacate riverbanks within 2 hours.', 'WEB', 'UNREAD', now, None),
        ('ALT-FLD-003', 'EVT-FLD-003', 3, 'HIGH', 'URBAN WATERLOGGING ALERT: Civil Lines and Daraganj underpasses submerged. Avoid low-elevation routes.', 'WEB', 'UNREAD', now, None)
    ]
    cursor.executemany('''
    INSERT OR IGNORE INTO alerts (id, event_id, user_id, severity, message, channel, status, created_at, acknowledged_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', alerts)

    # Initial Incidents
    incidents = [
        (
            'INC-FLD-001', 'EVT-FLD-001', 'Commander Sarah Vance', 'NDRF 11th Battalion + SDRF Water Rescue Unit',
            'ASSIGNED', 'CRITICAL',
            json.dumps([
                {'time': now, 'author': 'HydroAI Engine', 'text': 'Incident auto-created from CRITICAL Flood Event EVT-FLD-001 (Risk Score: 95.8/100)'},
                {'time': now, 'author': 'Commander Vance', 'text': 'Dispatched 8 Zodiac motorboats and mobilized 32 rescue divers to Sangam lowlands.'}
            ]),
            now, None
        ),
        (
            'INC-FLD-002', 'EVT-FLD-002', 'Commander Sarah Vance', 'Irrigation & Flood Control Sluice Squad',
            'UNDER_REVIEW', 'HIGH',
            json.dumps([
                {'time': now, 'author': 'HydroAI Engine', 'text': 'Incident auto-created from Dam Spillway Surge EVT-FLD-002'},
                {'time': now, 'author': 'Commander Vance', 'text': 'Pre-positioning sandbag levees and opening emergency bypass channels.'}
            ]),
            now, None
        )
    ]
    cursor.executemany('''
    INSERT OR IGNORE INTO incidents (id, event_id, verified_by, response_team, status, priority, actions, created_at, closed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', incidents)

    # Performance indexes for fast queries & real-time polling
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_alerts_user_status ON alerts(user_id, status, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_events_hazard_risk ON disaster_events(hazard_type, risk_score DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_incidents_event_status ON incidents(event_id, status)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_logged_in ON users(is_logged_in)")

    conn.commit()
