"""
Alert Dispatch and Escalation Service
Manages automated alert generation, user targeting, and emergency notification workflows.
"""

from datetime import datetime
import uuid
from typing import Dict, Any, List
from backend.models.database import get_db_connection
from backend.services.gis_service import find_affected_users

def generate_alert_for_event(event: Dict[str, Any]) -> List[str]:
    """
    Evaluates an active disaster event and dispatches targeted alerts to citizens and responders in range.
    """
    conn = get_db_connection()
    cursor = conn.cursor()

    event_id = event['id']
    severity = event['severity']
    risk_score = event['risk_score']
    hazard_type = event['hazard_type']
    lat = float(event['latitude'])
    lon = float(event['longitude'])
    radius = float(event.get('affected_radius', 5.0))

    # Fetch all users
    cursor.execute("SELECT id, name, email, role, latitude, longitude FROM users")
    users = [dict(row) for row in cursor.fetchall()]

    affected_users = find_affected_users(users, lat, lon, radius)
    created_alert_ids = []
    now = datetime.utcnow().isoformat()

    for user in affected_users:
        alert_id = f"ALT-{str(uuid.uuid4())[:8].upper()}"
        msg = f"[{severity} ALERT - {hazard_type.upper()}] Risk Score {risk_score}/100. Epicenter {user['distance_to_epicenter_km']}km from your location. {event.get('description', '')}"
        
        cursor.execute('''
        INSERT INTO alerts (id, event_id, user_id, severity, message, channel, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'WEB', 'UNREAD', ?)
        ''', (alert_id, event_id, user['id'], severity, msg, now))
        created_alert_ids.append(alert_id)

    # If severity is CRITICAL or HIGH, also auto-create an Incident for emergency responders if none exists
    if severity in ['HIGH', 'CRITICAL']:
        cursor.execute("SELECT id FROM incidents WHERE event_id = ? AND status != 'CLOSED'", (event_id,))
        existing_incident = cursor.fetchone()
        if not existing_incident:
            inc_id = f"INC-{str(uuid.uuid4())[:8].upper()}"
            actions_log = [
                {'time': now, 'author': 'AegisAlert Auto-Engine', 'text': f'High severity ({severity}) {hazard_type} event detected. Incident automatically raised.'}
            ]
            cursor.execute('''
            INSERT INTO incidents (id, event_id, verified_by, response_team, status, priority, actions, created_at)
            VALUES (?, ?, 'Auto-System', 'Disaster Rapid Response Team', 'NEW', ?, ?, ?)
            ''', (inc_id, event_id, severity, str(actions_log), now))

    conn.commit()
    conn.close()
    return created_alert_ids
