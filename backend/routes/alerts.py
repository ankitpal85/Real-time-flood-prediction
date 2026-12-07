from flask import Blueprint, request, jsonify
from datetime import datetime
from backend.models.database import get_db_connection

alerts_bp = Blueprint('alerts', __name__)

@alerts_bp.route('/', methods=['GET'])
def get_alerts():
    conn = get_db_connection()
    cursor = conn.cursor()
    user_id = request.args.get('user_id')
    status = request.args.get('status')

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
