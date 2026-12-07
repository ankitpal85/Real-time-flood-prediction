"""
Disaster Simulation Engine - 100% Focused on Flood Intelligence & Inundation
Supports real-time scenario playback and replay for River Basin, Dam Release,
and Urban Cloudburst Flood Scenarios.
"""

import time
import json
from datetime import datetime
from typing import Dict, Any, List
from backend.models.database import get_db_connection
from backend.services.risk_engine import assess_risk
from backend.services.alert_service import generate_alert_for_event

# Pre-configured Realistic Flood Disaster Scenarios
SCENARIOS = {
    'flood_ganga_surge': {
        'id': 'SCEN-FLD-01',
        'hazard_type': 'flood',
        'title': 'Prayagraj Sangam Monsoon Flash Flood Surge',
        'latitude': 25.4285,
        'longitude': 81.8845,
        'timeline': [
            {
                'step': 1,
                'phase': 'Onset of Heavy Basin Downpour',
                'features': {'rainfall_1h': 42.0, 'rainfall_24h': 85.0, 'water_level': 82.5, 'water_level_rate': 0.05, 'danger_mark': 84.73, 'soil_moisture': 72.0, 'forecast_rainfall': 60.0},
                'description': 'Monsoon clouds stall over catchment basin. Rain rate climbs to 42mm/h. Water level remains within safe bounds at 82.5m.'
            },
            {
                'step': 2,
                'phase': 'Catchment Runoff & Accelerating Surge',
                'features': {'rainfall_1h': 72.5, 'rainfall_24h': 140.0, 'water_level': 84.4, 'water_level_rate': 0.16, 'danger_mark': 84.73, 'soil_moisture': 88.0, 'forecast_rainfall': 95.0},
                'description': 'Water level reaches 84.4m, just 33cm below danger mark. Rate of rise accelerates to +0.16m/hr.'
            },
            {
                'step': 3,
                'phase': 'Breach of Danger Level - Critical Inundation',
                'features': {'rainfall_1h': 95.0, 'rainfall_24h': 210.0, 'water_level': 85.9, 'water_level_rate': 0.28, 'danger_mark': 84.73, 'soil_moisture': 98.0, 'forecast_rainfall': 130.0},
                'description': 'Ganga breaches 84.73m danger mark reaching 85.9m. Low-lying Ghats, Daraganj, and Kydganj residential sectors submerged.'
            }
        ]
    },
    'flood_yamuna_barrage_surge': {
        'id': 'SCEN-FLD-02',
        'hazard_type': 'flood',
        'title': 'Yamuna Upstream Dam Release & Rapid Surge',
        'latitude': 25.4180,
        'longitude': 81.8560,
        'timeline': [
            {
                'step': 1,
                'phase': 'Dam Spillway Gates Opened (320k Cusecs)',
                'features': {'rainfall_1h': 24.0, 'rainfall_24h': 65.0, 'water_level': 83.2, 'water_level_rate': 0.08, 'danger_mark': 84.75, 'soil_moisture': 78.0, 'forecast_rainfall': 50.0},
                'description': 'Upstream dam opens 12 spillway gates. Inflow into Yamuna basin reaches 320,000 cusecs.'
            },
            {
                'step': 2,
                'phase': 'Rapid Hydraulic Wave & Embankment Surcharge',
                'features': {'rainfall_1h': 55.0, 'rainfall_24h': 120.0, 'water_level': 84.5, 'water_level_rate': 0.20, 'danger_mark': 84.75, 'soil_moisture': 90.0, 'forecast_rainfall': 80.0},
                'description': 'Water surges to 84.5m, 25cm below danger mark. Hydraulic wave reaches Naini bridge with +0.20m/hr rise velocity.'
            },
            {
                'step': 3,
                'phase': 'Overtopping & Riverbank Breach Warning',
                'features': {'rainfall_1h': 82.0, 'rainfall_24h': 175.0, 'water_level': 85.4, 'water_level_rate': 0.24, 'danger_mark': 84.75, 'soil_moisture': 96.0, 'forecast_rainfall': 110.0},
                'description': 'Water level breaches 84.75m danger mark at 85.4m. Saraswati Ghat underpasses inundated. Mandatory evacuations triggered.'
            }
        ]
    },
    'flood_urban_drainage_cloudburst': {
        'id': 'SCEN-FLD-03',
        'hazard_type': 'flood',
        'title': 'Urban Lowland Cloudburst & Drainage Overflow',
        'latitude': 25.4480,
        'longitude': 81.8580,
        'timeline': [
            {
                'step': 1,
                'phase': 'Localized Extreme Cloudburst (78mm/h)',
                'features': {'rainfall_1h': 78.0, 'rainfall_24h': 110.0, 'water_level': 83.8, 'water_level_rate': 0.12, 'danger_mark': 84.50, 'soil_moisture': 85.0, 'forecast_rainfall': 70.0},
                'description': 'Severe cloudburst dumps 78mm of rainfall in 1 hour over Civil Lines and urban catchment.'
            },
            {
                'step': 2,
                'phase': 'Drainage Surcharge & Lowland Waterlogging',
                'features': {'rainfall_1h': 98.0, 'rainfall_24h': 160.0, 'water_level': 84.8, 'water_level_rate': 0.22, 'danger_mark': 84.50, 'soil_moisture': 95.0, 'forecast_rainfall': 90.0},
                'description': 'Municipal stormwater drainage overwhelmed. Waterlogging depths exceed 1.2 meters at arterial crossroads.'
            }
        ]
    },
    'flood_brahmaputra_overtopping': {
        'id': 'SCEN-FLD-04',
        'hazard_type': 'flood',
        'title': 'Brahmaputra Large-Scale Embankment Overtopping',
        'latitude': 26.1820,
        'longitude': 91.7580,
        'timeline': [
            {
                'step': 1,
                'phase': 'High Catchment Monsoonal Discharge',
                'features': {'rainfall_1h': 65.0, 'rainfall_24h': 180.0, 'water_level': 49.2, 'water_level_rate': 0.14, 'danger_mark': 49.68, 'soil_moisture': 92.0, 'forecast_rainfall': 120.0},
                'description': 'Continuous Himalayan runoff swells Brahmaputra channel. Water level is 48cm below danger level.'
            },
            {
                'step': 2,
                'phase': 'Embankment Breach & Wide Basin Submergence',
                'features': {'rainfall_1h': 110.0, 'rainfall_24h': 260.0, 'water_level': 50.8, 'water_level_rate': 0.32, 'danger_mark': 49.68, 'soil_moisture': 99.0, 'forecast_rainfall': 150.0},
                'description': 'River breaches 49.68m danger level reaching 50.8m. Earthen dyke overtopped. Broad-scale floodplain submerged.'
            }
        ]
    }
}

def execute_simulation_step(scenario_key: str, step_index: int) -> Dict[str, Any]:
    """
    Executes a step in the simulation scenario, updates database records, recalculates risk, and triggers alerts.
    """
    if scenario_key not in SCENARIOS:
        raise ValueError(f"Unknown scenario key: {scenario_key}")

    scenario = SCENARIOS[scenario_key]
    timeline = scenario['timeline']

    if step_index < 0 or step_index >= len(timeline):
        step_index = 0

    current_step = timeline[step_index]
    hazard_type = 'flood'
    features = current_step['features']

    # 1. Assess Risk using Engine
    risk_assessment = assess_risk('flood', features)
    risk_score = risk_assessment['risk_score']
    severity = risk_assessment['severity']
    confidence = risk_assessment['confidence']

    now = datetime.utcnow().isoformat()
    event_id = f"EVT-SIM-{scenario['id']}-{current_step['step']}"
    title = f"[SIMULATION] {scenario['title']} - Phase {current_step['step']}: {current_step['phase']}"
    description = current_step['description']
    lat = scenario['latitude']
    lon = scenario['longitude']
    radius = 5.0 + (risk_score / 20.0)

    # 2. Persist or Update Event Record in DB
    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute('''
    INSERT OR REPLACE INTO disaster_events 
    (id, hazard_type, title, description, timestamp, latitude, longitude, risk_score, severity, source, confidence, status, affected_radius, extra_data)
    VALUES (?, 'flood', ?, ?, ?, ?, ?, ?, ?, 'Simulation_Engine', ?, 'ACTIVE', ?, ?)
    ''', (event_id, title, description, now, lat, lon, risk_score, severity, confidence, radius, json.dumps(features)))

    # 3. Create Alert if High or Critical
    alert_id = None
    if severity in ['HIGH', 'CRITICAL']:
        alert_id = f"ALT-SIM-{scenario['id']}-{current_step['step']}"
        alert_msg = f"[{severity} FLOOD ALERT - {scenario['title']}]: {description}"
        cursor.execute('''
        INSERT OR REPLACE INTO alerts 
        (id, event_id, user_id, severity, message, channel, status, created_at)
        VALUES (?, ?, 3, ?, ?, 'WEB', 'UNREAD', ?)
        ''', (alert_id, event_id, severity, alert_msg, now))

    # 4. Create Incident Log
    incident_id = f"INC-SIM-{scenario['id']}-{current_step['step']}"
    actions = [
        {'time': now, 'author': 'Simulation Engine', 'text': f"Scenario step '{current_step['phase']}' executed."},
        {'time': now, 'author': 'HydroAI Sentinel', 'text': f"Hydrological risk calculated at {risk_score}/100 ({severity}). Evacuation corridors mapped."}
    ]
    cursor.execute('''
    INSERT OR REPLACE INTO incidents
    (id, event_id, verified_by, response_team, status, priority, actions, created_at)
    VALUES (?, ?, 'Simulation Commander Vance', 'NDRF 11th Water Rescue Battalion', 'ASSIGNED', ?, ?, ?)
    ''', (incident_id, event_id, severity, json.dumps(actions), now))

    conn.commit()
    conn.close()

    return {
        'scenario_id': scenario['id'],
        'step': current_step['step'],
        'phase': current_step['phase'],
        'description': description,
        'event_id': event_id,
        'alert_id': alert_id,
        'incident_id': incident_id,
        'risk_assessment': risk_assessment,
        'timestamp': now
    }
