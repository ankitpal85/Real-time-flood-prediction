from flask import Blueprint, request, jsonify
from datetime import datetime
from backend.models.database import get_db_connection
from backend.services.alert_service import (
    broadcast_advisory_to_location,
    dispatch_responders_for_event,
    trigger_citizen_sos,
)
from backend.services.messaging_service import get_channel_status

alerts_bp = Blueprint('alerts', __name__)

@alerts_bp.route('', methods=['GET', 'POST'])
@alerts_bp.route('/', methods=['GET', 'POST'])
def alerts_collection():
    if request.method == 'POST':
        return _handle_broadcast_request()

    conn = get_db_connection()
    cursor = conn.cursor()
    user_id = request.args.get('user_id')
    status = request.args.get('status')
    heartbeat = request.args.get('heartbeat')

    if user_id and heartbeat == '1':
        now = datetime.utcnow().isoformat()
        cursor.execute(
            "UPDATE users SET last_active = ?, is_logged_in = 1 WHERE id = ?",
            (now, user_id)
        )
        conn.commit()

    query = '''
    SELECT a.*, e.hazard_type, e.title as event_title, e.latitude as event_lat, e.longitude as event_lon
    FROM alerts a
    LEFT JOIN disaster_events e ON a.event_id = e.id
    WHERE 1=1
    '''
    params = []
    if user_id:
        query += " AND a.user_id = ?"
        params.append(user_id)
    if status:
        query += " AND a.status = ?"
        params.append(status)

    query += " ORDER BY a.created_at DESC LIMIT 50"

    cursor.execute(query, params)
    rows = cursor.fetchall()
    alerts = [dict(row) for row in rows]
    conn.close()
    return jsonify(alerts)

@alerts_bp.route('/broadcast', methods=['POST'])
def broadcast_advisory():
    return _handle_broadcast_request()

@alerts_bp.route('/dispatch-responders', methods=['POST'])
def dispatch_responders():
    data = request.get_json() or {}
    result = dispatch_responders_for_event(
        event_id=data.get('event_id', 'EVT-FLD-001'),
        commander_name=data.get('commander_name', 'Commander'),
        response_team=data.get('response_team', 'NDRF Unit 4 & Medical Trauma Units'),
        custom_message=data.get('message'),
    )
    return jsonify(result), 201

@alerts_bp.route('/sos', methods=['POST'])
def citizen_sos():
    data = request.get_json() or {}
    try:
        lat = float(data.get('latitude', 25.4358))
        lon = float(data.get('longitude', 81.8463))
    except (TypeError, ValueError):
        lat, lon = 25.4358, 81.8463

    try:
        people_count = int(data.get('people_count', 1) or 1)
    except (TypeError, ValueError):
        people_count = 1

    result = trigger_citizen_sos(
        user_id=data.get('user_id'),
        citizen_name=data.get('name', 'Stranded Citizen'),
        citizen_email=data.get('email', ''),
        citizen_phone=data.get('phone', ''),
        latitude=lat,
        longitude=lon,
        people_count=people_count,
        note=data.get('note', 'Immediate rescue assistance needed!'),
    )
    return jsonify(result), 201

@alerts_bp.route('/channels', methods=['GET'])
def alert_channels_status():
    return jsonify({'status': 'success', 'channels': get_channel_status()})

def _handle_broadcast_request():
    data = request.get_json() or {}
    event_id = data.get('event_id', 'EVT-FLD-001')
    severity = data.get('severity', 'CRITICAL')
    message = data.get(
        'message',
        'MANDATORY EVACUATION INITIATED BY COMMAND CENTER. PROCEED TO ELEVATED REFUGE SHELTERS.'
    )

    def _opt_float(val):
        try:
            return float(val) if val is not None else None
        except (TypeError, ValueError):
            return None

    result = broadcast_advisory_to_location(
        event_id=event_id,
        severity=severity,
        message=message,
        target_lat=_opt_float(data.get('latitude')),
        target_lon=_opt_float(data.get('longitude')),
        radius_km=_opt_float(data.get('radius_km')),
    )
    return jsonify(result), 201

@alerts_bp.route('/<alert_id>/acknowledge', methods=['POST'])
def acknowledge_alert(alert_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()

    cursor.execute('''
    UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_at = ?
    WHERE id = ?
    ''', (now, alert_id))

    conn.commit()
    conn.close()
    return jsonify({'status': 'success', 'acknowledged_at': now})

@alerts_bp.route('/acknowledge-all', methods=['POST'])
def acknowledge_all_alerts():
    data = request.get_json() or {}
    user_id = data.get('user_id')
    if user_id is None:
        return jsonify({'error': 'user_id is required'}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    cursor.execute('''
    UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_at = ?
    WHERE user_id = ? AND status = 'UNREAD'
    ''', (now, user_id))
    updated = cursor.rowcount
    conn.commit()
    conn.close()
    return jsonify({'status': 'success', 'acknowledged_count': updated})
