from flask import Blueprint, request, jsonify
import json
import uuid
from datetime import datetime
from backend.models.database import get_db_connection
from backend.services.flood_prediction import get_flood_directive
from backend.services.gis_service import haversine_distance_km, get_nearby_facilities
from backend.extensions import emit_realtime

incidents_bp = Blueprint('incidents', __name__)

@incidents_bp.route('', methods=['GET'])
@incidents_bp.route('/', methods=['GET'])
def get_all_incidents():
    conn = get_db_connection()
    cursor = conn.cursor()
    status_filter = request.args.get('status')
    user_lat = request.args.get('lat', type=float)
    user_lon = request.args.get('lon', type=float)

    query = '''
    SELECT i.*, e.hazard_type, e.title as event_title, e.description as event_description,
           e.severity, e.risk_score, e.latitude, e.longitude, e.affected_radius, e.extra_data
    FROM incidents i
    JOIN disaster_events e ON i.event_id = e.id
    WHERE 1=1
    '''
    params = []
    if status_filter and status_filter != 'all':
        query += " AND i.status = ?"
        params.append(status_filter)

    query += " ORDER BY i.created_at DESC"

    cursor.execute(query, params)
    rows = cursor.fetchall()
    incidents = []
    for row in rows:
        inc = dict(row)
        if inc.get('actions'):
            try:
                inc['actions'] = json.loads(inc['actions'])
            except Exception:
                pass

        extra = {}
        if inc.get('extra_data'):
            try:
                extra = json.loads(inc['extra_data'])
            except Exception:
                extra = {}
        inc['extra_data'] = extra

        # Provide actionable directives for responders ("what to do")
        directive = extra.get('recommended_action')
        if not directive:
            water_lvl = float(extra.get('water_level', 85.0) or 85.0)
            danger_lvl = float(extra.get('danger_mark', 84.73) or 84.73)
            sev = inc.get('severity') or inc.get('priority') or 'HIGH'
            directive = get_flood_directive(sev, water_lvl, danger_lvl)
        inc['recommended_action'] = directive

        if user_lat is not None and user_lon is not None and inc.get('latitude') is not None:
            inc['distance_km'] = haversine_distance_km(user_lat, user_lon, float(inc['latitude']), float(inc['longitude']))

        if inc.get('latitude') is not None and inc.get('longitude') is not None:
            inc['nearby_facilities'] = get_nearby_facilities(float(inc['latitude']), float(inc['longitude']), max_radius_km=15.0)[:4]

        incidents.append(inc)

    conn.close()
    return jsonify(incidents)

@incidents_bp.route('/<incident_id>', methods=['GET'])
def get_incident_by_id(incident_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('''
    SELECT i.*, e.hazard_type, e.title as event_title, e.risk_score, e.latitude, e.longitude, e.affected_radius, e.description as event_description
    FROM incidents i
    JOIN disaster_events e ON i.event_id = e.id
    WHERE i.id = ?
    ''', (incident_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return jsonify({'error': 'Incident not found'}), 404

    inc = dict(row)
    if inc.get('actions'):
        try:
            inc['actions'] = json.loads(inc['actions'])
        except Exception:
            pass
    conn.close()
    return jsonify(inc)

@incidents_bp.route('/', methods=['POST'])
def create_incident():
    data = request.get_json() or {}
    event_id = data.get('event_id')
    verified_by = data.get('verified_by', 'Administrator')
    response_team = data.get('response_team', 'Unassigned')
    priority = data.get('priority', 'HIGH')
    initial_note = data.get('note', 'Incident initiated by Command Center.')

    if not event_id:
        return jsonify({'error': 'event_id is required'}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()
    inc_id = f"INC-{str(uuid.uuid4())[:8].upper()}"

    actions_list = [
        {'time': now, 'author': verified_by, 'text': initial_note}
    ]

    cursor.execute('''
    INSERT INTO incidents (id, event_id, verified_by, response_team, status, priority, actions, created_at)
    VALUES (?, ?, ?, ?, 'VERIFIED', ?, ?, ?)
    ''', (inc_id, event_id, verified_by, response_team, priority, json.dumps(actions_list), now))

    conn.commit()
    conn.close()

    emit_realtime('incidents_updated', {'incident_id': inc_id}, room='role_admin')
    emit_realtime('incidents_updated', {'incident_id': inc_id}, room='role_responder')
    return jsonify({'status': 'success', 'incident_id': inc_id}), 201

@incidents_bp.route('/<incident_id>/update', methods=['POST'])
def update_incident(incident_id):
    data = request.get_json() or {}
    new_status = data.get('status')
    response_team = data.get('response_team')
    priority = data.get('priority')
    new_action_text = data.get('action_note')
    author = data.get('author', 'Commander')

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM incidents WHERE id = ?", (incident_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return jsonify({'error': 'Incident not found'}), 404

    inc = dict(row)
    actions = []
    if inc.get('actions'):
        try:
            actions = json.loads(inc['actions'])
        except Exception:
            actions = []

    now = datetime.utcnow().isoformat()
    if new_action_text:
        actions.append({'time': now, 'author': author, 'text': new_action_text})

    closed_at = now if new_status == 'CLOSED' else inc['closed_at']

    cursor.execute('''
    UPDATE incidents
    SET status = COALESCE(?, status),
        response_team = COALESCE(?, response_team),
        priority = COALESCE(?, priority),
        actions = ?,
        closed_at = ?
    WHERE id = ?
    ''', (new_status, response_team, priority, json.dumps(actions), closed_at, incident_id))

    conn.commit()
    conn.close()

    emit_realtime('incidents_updated', {'incident_id': incident_id, 'status': new_status}, room='role_admin')
    emit_realtime('incidents_updated', {'incident_id': incident_id, 'status': new_status}, room='role_responder')
    return jsonify({'status': 'success', 'incident_id': incident_id, 'updated_status': new_status})
