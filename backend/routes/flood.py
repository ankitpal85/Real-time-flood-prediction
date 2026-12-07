"""
Flood Intelligence & Prediction API Routes
Handles river station telemetry, lead-time flood prediction, scenario presets,
and real-time event triggering into the tactical GIS database.
"""

from flask import Blueprint, request, jsonify
import json
import uuid
from datetime import datetime
from backend.models.database import get_db_connection
from backend.services.flood_prediction import (
    predict_flood_inundation,
    RIVER_GAUGE_STATIONS
)
from backend.services.alert_service import generate_alert_for_event

flood_bp = Blueprint('flood', __name__)

PRESET_SCENARIOS = {
    'sangam_cloudburst_surge': {
        'id': 'FLOOD-SCEN-01',
        'title': 'Sangam Monsoon Cloudburst Surge (Catastrophic Breach)',
        'location': 'Prayagraj Sangam Confluence',
        'latitude': 25.4285,
        'longitude': 81.8845,
        'description': 'Violent cloudburst over catchment with 92mm/h downpour. Ganga level reaches 85.80m, +1.07m above danger mark. Fast surge +0.26m/hr.',
        'params': {
            'water_level': 85.80,
            'danger_mark': 84.73,
            'warning_mark': 83.73,
            'water_level_rate': 0.26,
            'rainfall_1h': 92.0,
            'rainfall_24h': 210.0,
            'forecast_rainfall': 130.0,
            'soil_moisture': 96.0,
            'dam_discharge_cusecs': 460000,
            'latitude': 25.4285,
            'longitude': 81.8845
        }
    },
    'yamuna_dam_discharge': {
        'id': 'FLOOD-SCEN-02',
        'title': 'Upstream Barrage Gate Release Surge (Imminent Breach)',
        'location': 'Naini Yamuna Bridge & Basin',
        'latitude': 25.4180,
        'longitude': 81.8560,
        'description': 'Upstream dam opens 14 spillway gates releasing 380,000 cusecs. Current level 84.40m, 35cm below danger mark, predicted to breach in 2.1 hours.',
        'params': {
            'water_level': 84.40,
            'danger_mark': 84.75,
            'warning_mark': 83.80,
            'water_level_rate': 0.18,
            'rainfall_1h': 45.0,
            'rainfall_24h': 110.0,
            'forecast_rainfall': 85.0,
            'soil_moisture': 84.0,
            'dam_discharge_cusecs': 380000,
            'latitude': 25.4180,
            'longitude': 81.8560
        }
    },
    'urban_drainage_flash': {
        'id': 'FLOOD-SCEN-03',
        'title': 'Urban Lowland Flash Inundation',
        'location': 'Civil Lines & Daraganj Drainage Outfall',
        'latitude': 25.4480,
        'longitude': 81.8580,
        'description': 'Intense localized rainfall (78mm/h) exceeds stormwater pumping capacity. Waterlogging depths up to 1.2m across major intersections.',
        'params': {
            'water_level': 84.85,
            'danger_mark': 84.50,
            'warning_mark': 83.50,
            'water_level_rate': 0.14,
            'rainfall_1h': 78.0,
            'rainfall_24h': 140.0,
            'forecast_rainfall': 90.0,
            'soil_moisture': 90.0,
            'dam_discharge_cusecs': 290000,
            'latitude': 25.4480,
            'longitude': 81.8580
        }
    },
    'safe_baseline_flow': {
        'id': 'FLOOD-SCEN-04',
        'title': 'Dry Season Normal Catchment Flow (Safe Margin)',
        'location': 'Ganga Sangam Confluence',
        'latitude': 25.4285,
        'longitude': 81.8845,
        'description': 'Mild precipitation. Ganga water level steady at 81.20m, 3.53m below danger mark. No threat.',
        'params': {
            'water_level': 81.20,
            'danger_mark': 84.73,
            'warning_mark': 83.73,
            'water_level_rate': 0.01,
            'rainfall_1h': 4.0,
            'rainfall_24h': 12.0,
            'forecast_rainfall': 8.0,
            'soil_moisture': 42.0,
            'dam_discharge_cusecs': 120000,
            'latitude': 25.4285,
            'longitude': 81.8845
        }
    }
}

@flood_bp.route('/stations', methods=['GET'])
def get_river_stations():
    """
    Returns real-time telemetry from automated river gauge monitoring stations.
    """
    return jsonify({
        'status': 'success',
        'count': len(RIVER_GAUGE_STATIONS),
        'stations': RIVER_GAUGE_STATIONS
    })

@flood_bp.route('/scenarios', methods=['GET'])
def get_scenarios():
    """
    Returns pre-configured realistic flood scenario presets for instant testing.
    """
    return jsonify({
        'status': 'success',
        'scenarios': PRESET_SCENARIOS
    })

@flood_bp.route('/predict', methods=['POST'])
def predict_flood():
    """
    Accepts hydrological parameters and runs AI & physics lead-time inundation modeling.
    """
    data = request.get_json() or {}
    try:
        prediction = predict_flood_inundation(data)
        return jsonify(prediction)
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 400

@flood_bp.route('/trigger-realtime', methods=['POST'])
def trigger_realtime_flood():
    """
    Simulates real-time flood detection or predicted breach:
    Ingests event into disaster_events, calculates risk, dispatches alerts, logs incident response, and saves model run.
    """
    data = request.get_json() or {}
    
    # Run prediction calculation to ensure verified metrics
    prediction = predict_flood_inundation(data)
    
    lat = float(data.get('latitude', 25.4285) or 25.4285)
    lon = float(data.get('longitude', 81.8845) or 81.8845)
    title = data.get('title') or prediction['alert_title']
    
    curr_level = prediction['current_water_level_m']
    danger_lvl = prediction['danger_level_m']
    rate = prediction['effective_rate_of_rise_m_hr']
    time_desc = prediction['time_to_breach_description']
    
    description = (
        f"Real-Time River Gauge Ingestion: Water level at {curr_level}m (Danger: {danger_lvl}m). "
        f"Surge velocity: +{rate}m/hr. {time_desc}. "
        f"Estimated Inundation: ~{prediction['inundation_area_sqkm']}km² affecting ~{prediction['estimated_population_affected']:,} residents."
    )
    
    risk_score = prediction['risk_score']
    severity = prediction['severity']
    confidence = prediction['confidence']
    radius = prediction['estimated_inundation_radius_km']
    
    now = datetime.utcnow().isoformat()
    event_id = f"EVT-FLD-{str(uuid.uuid4())[:6].upper()}"
    
    extra_data = {
        'rainfall_1h': float(data.get('rainfall_1h', 84.0) or 84.0),
        'rainfall_24h': float(data.get('rainfall_24h', 160.0) or 160.0),
        'water_level': curr_level,
        'danger_mark': danger_lvl,
        'water_level_rate': rate,
        'forecast_rainfall': float(data.get('forecast_rainfall', 110.0) or 110.0),
        'soil_moisture': float(data.get('soil_moisture', 92.0) or 92.0),
        'dam_discharge_cusecs': float(data.get('dam_discharge_cusecs', 350000.0) or 350000.0),
        'time_to_breach_hrs': prediction['time_to_breach_hrs'],
        'time_to_breach_description': time_desc,
        'inundation_area_sqkm': prediction['inundation_area_sqkm'],
        'estimated_population_affected': prediction['estimated_population_affected'],
        'hydrograph_projection': prediction['hydrograph_projection'],
        'inundation_geojson': prediction['inundation_geojson'],
        'recommended_action': prediction['recommended_action']
    }
    
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # 1. Insert Disaster Event
    cursor.execute('''
    INSERT INTO disaster_events (id, hazard_type, title, description, timestamp, latitude, longitude, risk_score, severity, source, confidence, status, affected_radius, extra_data)
    VALUES (?, 'flood', ?, ?, ?, ?, ?, ?, ?, 'Automated_Hydrological_Telemetry_AI', ?, 'ACTIVE', ?, ?)
    ''', (event_id, title, description, now, lat, lon, risk_score, severity, confidence, radius, json.dumps(extra_data)))
    
    # 2. Insert Model Run Log
    model_run_id = f"MR-FLD-{str(uuid.uuid4())[:6].upper()}"
    cursor.execute('''
    INSERT INTO model_runs (id, model_name, model_version, input_reference, prediction, confidence, inference_time_ms, created_at)
    VALUES (?, 'HydroAI_Inundation_Predictor_v2', '2.0.0', ?, ?, ?, ?, ?)
    ''', (model_run_id, json.dumps({'water_level': curr_level, 'danger_mark': danger_lvl, 'rate': rate}), severity, confidence, prediction['inference_time_ms'], now))
    
    # 3. Create Incident Record
    incident_id = f"INC-FLD-{str(uuid.uuid4())[:6].upper()}"
    init_actions = [
        {'time': now, 'author': 'HydroAI Engine', 'text': f"Real-time flood alert triggered: Risk Score {risk_score}/100 ({severity})."},
        {'time': now, 'author': 'System', 'text': f"{time_desc}. Evacuation advisory issued for {prediction['recommended_action']['target_sectors']}."}
    ]
    cursor.execute('''
    INSERT INTO incidents (id, event_id, verified_by, response_team, status, priority, actions, created_at)
    VALUES (?, ?, 'HydroAI Automated Sentinel', 'NDRF 11th Water Rescue + SDRF', 'VERIFIED', ?, ?, ?)
    ''', (incident_id, event_id, severity, json.dumps(init_actions), now))
    
    # 4. Generate Alert
    alert_id = f"ALT-FLD-{str(uuid.uuid4())[:6].upper()}"
    alert_msg = f"{prediction['recommended_action']['directive_title']}: {description}"
    cursor.execute('''
    INSERT INTO alerts (id, event_id, user_id, severity, message, channel, status, created_at)
    VALUES (?, ?, 3, ?, ?, 'WEB', 'UNREAD', ?)
    ''', (alert_id, event_id, severity, alert_msg, now))
    
    conn.commit()
    conn.close()
    
    return jsonify({
        'status': 'success',
        'message': 'Real-time flood observation ingested, AI predicted & alerts dispatched successfully.',
        'event_id': event_id,
        'incident_id': incident_id,
        'alert_id': alert_id,
        'prediction': prediction,
        'event': {
            'id': event_id,
            'hazard_type': 'flood',
            'title': title,
            'description': description,
            'latitude': lat,
            'longitude': lon,
            'risk_score': risk_score,
            'severity': severity,
            'confidence': confidence,
            'affected_radius': radius,
            'extra_data': extra_data,
            'timestamp': now
        }
    })
