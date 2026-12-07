from flask import Blueprint, request, jsonify
import json
import uuid
from datetime import datetime
from backend.models.database import get_db_connection
from backend.services.risk_engine import assess_risk
from backend.services.alert_service import generate_alert_for_event
from backend.services.gis_service import get_nearby_facilities

events_bp = Blueprint('events', __name__)

@events_bp.route('/', methods=['GET'])
def get_all_events():
    conn = get_db_connection()
    cursor = conn.cursor()
    hazard_filter = request.args.get('hazard_type')
    status_filter = request.args.get('status')

    query = "SELECT * FROM disaster_events WHERE 1=1"
    params = []

    if hazard_filter and hazard_filter != 'all':
        query += " AND hazard_type = ?"
        params.append(hazard_filter)

    if status_filter and status_filter != 'all':
        query += " AND status = ?"
        params.append(status_filter)

    query += " ORDER BY risk_score DESC, timestamp DESC"

    cursor.execute(query, params)
    rows = cursor.fetchall()
    events = []
    for row in rows:
        evt = dict(row)
        if evt.get('extra_data'):
            try:
                evt['extra_data'] = json.loads(evt['extra_data'])
            except Exception:
                pass
        events.append(evt)

    conn.close()
    return jsonify(events)

@events_bp.route('/<event_id>', methods=['GET'])
def get_event_details(event_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM disaster_events WHERE id = ?", (event_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return jsonify({'error': 'Event not found'}), 404

    event = dict(row)
    if event.get('extra_data'):
        try:
            event['extra_data'] = json.loads(event['extra_data'])
        except Exception:
            pass

    # Get nearby facilities
    facilities = get_nearby_facilities(float(event['latitude']), float(event['longitude']), max_radius_km=15.0)
    event['nearby_facilities'] = facilities

    # Get associated incident
    cursor.execute("SELECT * FROM incidents WHERE event_id = ?", (event_id,))
    inc_row = cursor.fetchone()
    if inc_row:
        inc_dict = dict(inc_row)
        if inc_dict.get('actions'):
            try:
                inc_dict['actions'] = json.loads(inc_dict['actions'])
            except Exception:
                pass
        event['incident'] = inc_dict

    conn.close()
    return jsonify(event)

@events_bp.route('/', methods=['POST'])
def create_or_ingest_event():
    """
    Ingests an observation/event, triggers the AI/Rule risk assessment engine, persists the record, and dispatches alerts.
    """
    data = request.get_json() or {}
    hazard_type = 'flood'
    title = data.get('title', "Active River Basin Flood Alert")
    description = data.get('description', '')
    lat = float(data.get('latitude', 25.4358))
    lon = float(data.get('longitude', 81.8463))
    source = data.get('source', 'Manual_Telemetry_Report')
    features = data.get('features', {})

    # Calculate Risk Score via Engine
    risk_assessment = assess_risk(hazard_type, features)
    risk_score = risk_assessment['risk_score']
    severity = risk_assessment['severity']
    confidence = risk_assessment['confidence']

    now = datetime.utcnow().isoformat()
    event_id = f"EVT-{str(uuid.uuid4())[:8].upper()}"
    radius = 6.0 if hazard_type == 'flood' else (30.0 if hazard_type == 'earthquake' else 4.0)

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('''
    INSERT INTO disaster_events (id, hazard_type, title, description, timestamp, latitude, longitude, risk_score, severity, source, confidence, status, affected_radius, extra_data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
    ''', (event_id, hazard_type, title, description, now, lat, lon, risk_score, severity, source, confidence, radius, json.dumps(features)))

    # Record model run
    model_run_id = f"MR-{str(uuid.uuid4())[:8].upper()}"
    cursor.execute('''
    INSERT INTO model_runs (id, model_name, model_version, input_reference, prediction, confidence, inference_time_ms, created_at)
    VALUES (?, ?, '1.0.0', ?, ?, ?, 8.5, ?)
    ''', (model_run_id, f"{hazard_type.capitalize()}_Hybrid_Risk_Model", json.dumps(features), severity, confidence, now))

    conn.commit()
    conn.close()

    event_dict = {
        'id': event_id,
        'hazard_type': hazard_type,
        'title': title,
        'description': description,
        'severity': severity,
        'risk_score': risk_score,
        'latitude': lat,
        'longitude': lon,
        'affected_radius': radius
    }
    generate_alert_for_event(event_dict)

    return jsonify({
        'status': 'success',
        'event_id': event_id,
        'risk_assessment': risk_assessment
    }), 201

@events_bp.route('/assess-preview', methods=['POST'])
def preview_risk_assessment():
    """
    Simulates / tests risk calculations on the fly without saving to database.
    """
    data = request.get_json() or {}
    hazard_type = data.get('hazard_type', 'flood')
    features = data.get('features', {})
    assessment = assess_risk(hazard_type, features)
    return jsonify(assessment)
