"""
Alert Dispatch and Escalation Service
Manages automated alert generation, user targeting, and emergency notification workflows.
"""

from datetime import datetime
import json
import uuid
from typing import Dict, Any, List
from backend.models.database import get_db_connection
from backend.services.gis_service import find_affected_users, haversine_distance_km
from backend.services.messaging_service import dispatch_external_notifications
from backend.extensions import emit_realtime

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


def broadcast_advisory_to_location(
    event_id: str,
    severity: str,
    message: str,
    target_lat: float = None,
    target_lon: float = None,
    radius_km: float = None,
    channel: str = 'WEB_PUSH',
) -> Dict[str, Any]:
    """
    Broadcasts an evacuation advisory notification to all currently logged-in users
    within the target event's affected location radius.
    """
    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT id, title, hazard_type, severity, latitude, longitude, affected_radius FROM disaster_events WHERE id = ?",
        (event_id,),
    )
    event_row = cursor.fetchone()
    if not event_row:
        cursor.execute(
            "SELECT id, title, hazard_type, severity, latitude, longitude, affected_radius FROM disaster_events ORDER BY risk_score DESC LIMIT 1"
        )
        event_row = cursor.fetchone()

    event_info = dict(event_row) if event_row else {}
    resolved_event_id = event_info.get('id', event_id or 'EVT-FLD-001')
    lat = float(target_lat if target_lat is not None else event_info.get('latitude', 25.4358))
    lon = float(target_lon if target_lon is not None else event_info.get('longitude', 81.8463))
    effective_radius = float(radius_km if radius_km is not None else max(float(event_info.get('affected_radius') or 10.0), 10.0))
    event_title = event_info.get('title', 'Active Flood Emergency')

    cursor.execute(
        "SELECT id, name, email, phone, role, latitude, longitude, is_logged_in FROM users"
    )
    all_users = [dict(row) for row in cursor.fetchall()]
    all_affected = find_affected_users(all_users, lat, lon, effective_radius)
    affected_users = [u for u in all_affected if u.get('is_logged_in') == 1]

    now = datetime.utcnow().isoformat()
    created_alerts = []
    notified_users = []

    for user in affected_users:
        alert_id = f"ALT-{str(uuid.uuid4())[:8].upper()}"
        dist = user['distance_to_epicenter_km']
        personalized_msg = (
            f"[{event_title} • {dist} km away] {message}"
        )
        cursor.execute(
            '''
            INSERT INTO alerts (id, event_id, user_id, severity, message, channel, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'UNREAD', ?)
            ''',
            (alert_id, resolved_event_id, user['id'], severity, personalized_msg, channel, now),
        )
        alert_obj = {
            'id': alert_id,
            'event_id': resolved_event_id,
            'user_id': user['id'],
            'severity': severity,
            'message': personalized_msg,
            'channel': channel,
            'status': 'UNREAD',
            'created_at': now,
        }
        created_alerts.append(alert_obj)
        notified_users.append({
            'id': user['id'],
            'name': user['name'],
            'email': user['email'],
            'role': user['role'],
            'distance_km': dist,
        })

    conn.commit()
    conn.close()

    # Instant WebSocket push (<100ms) to logged-in users in that location
    for alert_obj in created_alerts:
        emit_realtime('new_alert', alert_obj, room=f"user_{alert_obj['user_id']}")

    # External SMS / WhatsApp / Email push for all registered users in radius (even if browser closed)
    ext_delivery = dispatch_external_notifications(
        all_affected,
        subject=f"[{severity}] AegisFlood Evacuation Advisory — {event_title}",
        body=f"AEGIS FLOOD {severity} ALERT ({event_title}): {message}",
    )

    return {
        'status': 'success',
        'event_id': resolved_event_id,
        'event_title': event_title,
        'target_location': {'latitude': lat, 'longitude': lon},
        'radius_km': effective_radius,
        'logged_in_total': sum(1 for u in all_users if u.get('is_logged_in') == 1),
        'notified_count': len(notified_users),
        'notified_users': notified_users,
        'alerts': created_alerts,
        'external_delivery': ext_delivery,
    }


def dispatch_responders_for_event(
    event_id: str,
    commander_name: str = 'Commander',
    response_team: str = 'NDRF & Medical Trauma Unit',
    custom_message: str = None,
) -> Dict[str, Any]:
    """
    Dispatches an emergency team order directly to all logged-in responders
    and creates/updates the active incident mission log.
    """
    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT id, title, hazard_type, severity, latitude, longitude, affected_radius FROM disaster_events WHERE id = ?",
        (event_id,),
    )
    event_row = cursor.fetchone()
    if not event_row:
        cursor.execute(
            "SELECT id, title, hazard_type, severity, latitude, longitude, affected_radius FROM disaster_events ORDER BY risk_score DESC LIMIT 1"
        )
        event_row = cursor.fetchone()

    event_info = dict(event_row) if event_row else {}
    resolved_event_id = event_info.get('id', event_id or 'EVT-FLD-001')
    event_title = event_info.get('title', 'Active Flood Emergency')
    severity = event_info.get('severity', 'CRITICAL')
    lat = float(event_info.get('latitude', 25.4358))
    lon = float(event_info.get('longitude', 81.8463))
    now = datetime.utcnow().isoformat()

    # Create or update incident mission so responder sees immediate assignment
    cursor.execute(
        "SELECT id, actions FROM incidents WHERE event_id = ? AND status != 'CLOSED' ORDER BY created_at DESC LIMIT 1",
        (resolved_event_id,),
    )
    inc_row = cursor.fetchone()
    dispatch_note = custom_message or (
        f"DISPATCH ORDER ({response_team}): Mobilize immediately to {event_title} ({lat:.4f}, {lon:.4f})."
    )

    if inc_row:
        incident_id = inc_row['id']
        try:
            actions = json.loads(inc_row['actions'] or '[]')
        except Exception:
            actions = []
        actions.append({'time': now, 'author': commander_name, 'text': dispatch_note})
        cursor.execute(
            "UPDATE incidents SET status = 'ASSIGNED', response_team = ?, actions = ? WHERE id = ?",
            (response_team, json.dumps(actions), incident_id),
        )
    else:
        incident_id = f"INC-{str(uuid.uuid4())[:8].upper()}"
        actions = [{'time': now, 'author': commander_name, 'text': dispatch_note}]
        cursor.execute(
            '''
            INSERT INTO incidents (id, event_id, verified_by, response_team, status, priority, actions, created_at)
            VALUES (?, ?, ?, ?, 'ASSIGNED', ?, ?, ?)
            ''',
            (incident_id, resolved_event_id, commander_name, response_team, severity, json.dumps(actions), now),
        )

    # Notify all currently logged-in responders directly
    cursor.execute(
        "SELECT id, name, email, phone, role, latitude, longitude, is_logged_in FROM users WHERE role = 'responder'"
    )
    all_responders = [dict(row) for row in cursor.fetchall()]
    responders = [r for r in all_responders if r.get('is_logged_in') == 1]

    notified_responders = []
    created_alerts = []
    for resp in responders:
        r_lat = float(resp.get('latitude') or lat)
        r_lon = float(resp.get('longitude') or lon)
        dist_km = haversine_distance_km(lat, lon, r_lat, r_lon)
        alert_id = f"ALT-DISP-{str(uuid.uuid4())[:6].upper()}"
        msg = (
            f"DISPATCH ORDER [{incident_id}] • {event_title} ({dist_km} km from you, coords {lat:.4f}, {lon:.4f}): "
            f"{custom_message or 'Mobilize rescue units immediately and report status.'}"
        )
        cursor.execute(
            '''
            INSERT INTO alerts (id, event_id, user_id, severity, message, channel, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'DISPATCH', 'UNREAD', ?)
            ''',
            (alert_id, resolved_event_id, resp['id'], severity, msg, now),
        )
        created_alerts.append({
            'id': alert_id,
            'event_id': resolved_event_id,
            'user_id': resp['id'],
            'severity': severity,
            'message': msg,
            'channel': 'DISPATCH',
            'status': 'UNREAD',
            'created_at': now,
        })
        notified_responders.append({
            'id': resp['id'],
            'name': resp['name'],
            'email': resp['email'],
            'distance_km': dist_km,
        })

    conn.commit()
    conn.close()

    # Instant WebSocket push (<100ms)
    for alert_obj in created_alerts:
        emit_realtime('new_alert', alert_obj, room=f"user_{alert_obj['user_id']}")
    emit_realtime('incidents_updated', {'incident_id': incident_id, 'event_id': resolved_event_id}, room='role_responder')
    emit_realtime('incidents_updated', {'incident_id': incident_id, 'event_id': resolved_event_id}, room='role_admin')

    ext_delivery = dispatch_external_notifications(
        all_responders,
        subject=f"[DISPATCH {incident_id}] {event_title}",
        body=f"DISPATCH ORDER [{incident_id}] to {event_title} ({lat:.4f}, {lon:.4f}): {dispatch_note}",
    )

    return {
        'status': 'success',
        'incident_id': incident_id,
        'event_id': resolved_event_id,
        'event_title': event_title,
        'target_location': {'latitude': lat, 'longitude': lon},
        'notified_count': len(notified_responders),
        'notified_responders': notified_responders,
        'alerts': created_alerts,
        'external_delivery': ext_delivery,
    }


def trigger_citizen_sos(
    user_id: int = None,
    citizen_name: str = 'Stranded Citizen',
    citizen_email: str = '',
    citizen_phone: str = '',
    latitude: float = 25.4358,
    longitude: float = 81.8463,
    people_count: int = 1,
    note: str = 'Immediate rescue needed!',
) -> Dict[str, Any]:
    """
    Processes a Citizen SOS distress signal:
    1) Creates a CRITICAL SOS event pinned on Commander's GIS map
    2) Creates an urgent Rescue Incident visible immediately to Responders
    3) Sends real-time WebSocket + DB alerts + SMS/WhatsApp/Email to Commanders & Responders
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    lat = float(latitude)
    lon = float(longitude)
    count = max(1, int(people_count or 1))
    clean_note = (note or 'Immediate rescue assistance needed!').strip()

    event_id = f"EVT-SOS-{str(uuid.uuid4())[:6].upper()}"
    incident_id = f"INC-SOS-{str(uuid.uuid4())[:6].upper()}"

    contact_parts = [citizen_name]
    if citizen_phone:
        contact_parts.append(f"Tel: {citizen_phone}")
    if citizen_email:
        contact_parts.append(citizen_email)
    contact_str = " | ".join(contact_parts)

    event_title = f"CITIZEN SOS: {citizen_name} ({count} person{'s' if count > 1 else ''})"
    event_desc = f"EMERGENCY SOS DISTRESS CALL from {contact_str} at ({lat:.4f}, {lon:.4f}): {clean_note}"

    extra_data = {
        'is_sos': True,
        'citizen_user_id': user_id,
        'citizen_name': citizen_name,
        'citizen_phone': citizen_phone,
        'citizen_email': citizen_email,
        'people_count': count,
        'sos_note': clean_note,
        'recommended_action': {
            'directive_title': f'URGENT CITIZEN SOS RESCUE ({count} PERSON{"S" if count > 1 else ""})',
            'target_sectors': f'SOS GPS Pin ({lat:.4f}, {lon:.4f})',
            'instructions': [
                f'Navigate immediately to SOS coordinates ({lat:.4f}, {lon:.4f}).',
                f'Contact/locate {citizen_name}' + (f' on {citizen_phone}.' if citizen_phone else '.'),
                f'Extract {count} stranded citizen(s) with life jackets / rescue boat.',
                'Provide first aid and transport to nearest Relief Shelter or Trauma Hospital.'
            ],
            'safe_shelters': ['Sector 4 High-Ground Community Shelter Alpha', 'SRN Apex Trauma Medical Center'],
            'evacuation_priority': 'SOS_LIFE_SAFETY_1'
        }
    }

    cursor.execute(
        '''
        INSERT INTO disaster_events
        (id, hazard_type, title, description, timestamp, latitude, longitude, risk_score, severity, source, confidence, status, affected_radius, extra_data)
        VALUES (?, 'flood', ?, ?, ?, ?, ?, 98.0, 'CRITICAL', 'CITIZEN_SOS', 1.0, 'ACTIVE', 1.5, ?)
        ''',
        (event_id, event_title, event_desc, now, lat, lon, json.dumps(extra_data)),
    )

    init_actions = [
        {'time': now, 'author': f'SOS ({citizen_name})', 'text': f'{clean_note} ({count} person(s) stranded at {lat:.4f}, {lon:.4f})'}
    ]
    cursor.execute(
        '''
        INSERT INTO incidents (id, event_id, verified_by, response_team, status, priority, actions, created_at)
        VALUES (?, ?, ?, 'Nearest Rapid Rescue Unit', 'NEW', 'CRITICAL', ?, ?)
        ''',
        (incident_id, event_id, f'Citizen SOS: {citizen_name}', json.dumps(init_actions), now),
    )

    cursor.execute(
        "SELECT id, name, email, phone, role, latitude, longitude, is_logged_in FROM users WHERE role IN ('responder', 'admin')"
    )
    staff = [dict(row) for row in cursor.fetchall()]
    active_staff = [s for s in staff if s.get('is_logged_in') == 1]

    created_alerts = []
    notified_staff = []
    for member in active_staff:
        m_lat = float(member.get('latitude') or lat)
        m_lon = float(member.get('longitude') or lon)
        dist_km = haversine_distance_km(lat, lon, m_lat, m_lon)
        alert_id = f"ALT-SOS-{str(uuid.uuid4())[:6].upper()}"
        msg = (
            f"🆘 SOS DISTRESS [{incident_id}] from {citizen_name} ({count} stranded, {dist_km} km away at {lat:.4f}, {lon:.4f})"
            + (f", Phone: {citizen_phone}" if citizen_phone else "")
            + f": {clean_note}"
        )
        cursor.execute(
            '''
            INSERT INTO alerts (id, event_id, user_id, severity, message, channel, status, created_at)
            VALUES (?, ?, ?, 'CRITICAL', ?, 'SOS_DISPATCH', 'UNREAD', ?)
            ''',
            (alert_id, event_id, member['id'], msg, now),
        )
        created_alerts.append({
            'id': alert_id,
            'event_id': event_id,
            'user_id': member['id'],
            'severity': 'CRITICAL',
            'message': msg,
            'channel': 'SOS_DISPATCH',
            'status': 'UNREAD',
            'created_at': now,
        })
        notified_staff.append({
            'id': member['id'],
            'name': member['name'],
            'role': member['role'],
            'distance_km': dist_km,
        })

    conn.commit()
    conn.close()

    # Instant WebSocket broadcast (<100ms) to Commanders & Responders
    sos_payload = {
        'event_id': event_id,
        'incident_id': incident_id,
        'citizen_name': citizen_name,
        'citizen_phone': citizen_phone,
        'people_count': count,
        'latitude': lat,
        'longitude': lon,
        'note': clean_note,
        'title': event_title,
    }
    for alert_obj in created_alerts:
        emit_realtime('new_alert', alert_obj, room=f"user_{alert_obj['user_id']}")
    for target_role in ('role_admin', 'role_responder'):
        emit_realtime('sos_emergency', sos_payload, room=target_role)
        emit_realtime('events_updated', {'event_id': event_id, 'is_sos': True}, room=target_role)
        emit_realtime('incidents_updated', {'incident_id': incident_id, 'is_sos': True}, room=target_role)

    ext_delivery = dispatch_external_notifications(
        staff,
        subject=f"🆘 CITIZEN SOS RESCUE [{incident_id}] — {citizen_name}",
        body=event_desc,
    )

    return {
        'status': 'success',
        'event_id': event_id,
        'incident_id': incident_id,
        'latitude': lat,
        'longitude': lon,
        'notified_count': len(notified_staff),
        'notified_staff': notified_staff,
        'external_delivery': ext_delivery,
    }
