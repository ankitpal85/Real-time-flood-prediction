"""
Hybrid AI & Rule-based Risk Engine
Calculates standardized 0-100 risk scores, severity classifications, and confidence metrics for Flood, Earthquake, Wildfire, and Landslide hazards.
"""

from typing import Dict, Any, Tuple
import math

def calculate_flood_risk(features: Dict[str, Any]) -> Dict[str, Any]:
    """
    Calculates flood risk score using rainfall trends, water level velocity, and soil saturation.
    """
    rainfall_1h = float(features.get('rainfall_1h', 0.0) or 0.0)
    rainfall_24h = float(features.get('rainfall_24h', rainfall_1h * 3.5) or 0.0)
    water_level = float(features.get('water_level', 80.0) or 80.0)
    danger_mark = float(features.get('danger_mark', 84.73) or 84.73)
    water_level_rate = float(features.get('water_level_rate', 0.0) or 0.0) # m/hr
    soil_moisture = float(features.get('soil_moisture', 50.0) or 50.0) # %
    forecast_rain = float(features.get('forecast_rainfall', 0.0) or 0.0) # mm next 6h

    # Component Scores
    # 1. Rain intensity (0-30 pts)
    rain_score = min(30.0, (rainfall_1h / 60.0) * 20.0 + (rainfall_24h / 200.0) * 10.0)

    # 2. Water Level relative to Danger Level (0-35 pts)
    water_diff = water_level - danger_mark
    if water_diff >= 1.0:
        water_score = 35.0
    elif water_diff >= 0.0:
        water_score = 25.0 + (water_diff * 10.0)
    elif water_diff >= -1.0:
        water_score = 15.0 + (1.0 + water_diff) * 10.0
    else:
        water_score = max(0.0, 15.0 - abs(water_diff + 1.0) * 3.0)

    # 3. Rate of Rise (0-20 pts)
    # If rate is > 0.15 m/hr, rapid surge
    rate_score = min(20.0, max(0.0, (water_level_rate / 0.25) * 20.0))

    # 4. Soil Saturation & Forecast (0-15 pts)
    soil_forecast_score = min(15.0, (soil_moisture / 100.0) * 8.0 + (forecast_rain / 80.0) * 7.0)

    raw_score = rain_score + water_score + rate_score + soil_forecast_score
    risk_score = round(min(100.0, max(0.0, raw_score)), 1)

    # Confirmation and Multi-signal Escalation check
    abnormal_signals = 0
    if rainfall_1h > 50.0 or rainfall_24h > 150.0: abnormal_signals += 1
    if water_level >= danger_mark: abnormal_signals += 1
    if water_level_rate > 0.12: abnormal_signals += 1
    if soil_moisture > 85.0: abnormal_signals += 1

    # Threshold classification
    severity, confidence = classify_severity(risk_score, abnormal_signals)

    return {
        'hazard_type': 'flood',
        'risk_score': risk_score,
        'severity': severity,
        'confidence': round(confidence, 2),
        'abnormal_signals_count': abnormal_signals,
        'breakdown': {
            'rain_score': round(rain_score, 1),
            'water_level_score': round(water_score, 1),
            'rate_of_rise_score': round(rate_score, 1),
            'soil_forecast_score': round(soil_forecast_score, 1)
        },
        'recommended_action': get_hazard_action('flood', severity)
    }

def calculate_earthquake_risk(features: Dict[str, Any]) -> Dict[str, Any]:
    """
    Calculates earthquake impact and warning risk using USGS seismic parameters, magnitude, focal depth, and user distance.
    """
    magnitude = float(features.get('magnitude', 3.0) or 3.0)
    depth_km = max(1.0, float(features.get('depth_km', 10.0) or 10.0))
    distance_km = float(features.get('distance_km', 25.0) or 25.0)
    pga_g = float(features.get('pga_g', 0.05) or 0.05) # Peak ground acceleration

    # Magnitude impact (0-50 pts)
    # Richter scale is logarithmic
    if magnitude < 3.5:
        mag_score = (magnitude / 3.5) * 15.0
    elif magnitude < 5.0:
        mag_score = 15.0 + ((magnitude - 3.5) / 1.5) * 15.0
    elif magnitude < 6.5:
        mag_score = 30.0 + ((magnitude - 5.0) / 1.5) * 12.0
    else:
        mag_score = 42.0 + min(8.0, (magnitude - 6.5) * 4.0)

    # Focal depth factor (0-25 pts): Shallower quakes (< 20km) cause much higher surface destruction
    if depth_km <= 10.0:
        depth_score = 25.0
    elif depth_km <= 30.0:
        depth_score = 25.0 - ((depth_km - 10.0) / 20.0) * 10.0
    elif depth_km <= 70.0:
        depth_score = 15.0 - ((depth_km - 30.0) / 40.0) * 8.0
    else:
        depth_score = max(2.0, 7.0 - (depth_km / 200.0) * 5.0)

    # Distance attenuation factor (0-25 pts)
    # Attenuation ~ 1 / (1 + dist/20)
    dist_factor = 1.0 / (1.0 + (distance_km / 35.0))
    dist_score = min(25.0, 25.0 * dist_factor)

    raw_score = mag_score + depth_score + dist_score
    risk_score = round(min(100.0, max(0.0, raw_score)), 1)

    abnormal_signals = 0
    if magnitude >= 5.0: abnormal_signals += 1
    if depth_km <= 15.0: abnormal_signals += 1
    if distance_km <= 40.0: abnormal_signals += 1
    if pga_g >= 0.10: abnormal_signals += 1

    severity, confidence = classify_severity(risk_score, abnormal_signals)

    return {
        'hazard_type': 'earthquake',
        'risk_score': risk_score,
        'severity': severity,
        'confidence': round(confidence, 2),
        'abnormal_signals_count': abnormal_signals,
        'breakdown': {
            'magnitude_score': round(mag_score, 1),
            'depth_factor_score': round(depth_score, 1),
            'distance_impact_score': round(dist_score, 1)
        },
        'recommended_action': get_hazard_action('earthquake', severity)
    }

def calculate_wildfire_risk(features: Dict[str, Any]) -> Dict[str, Any]:
    """
    Combines ResNet18 visual probability with weather evidence (temperature, relative humidity, wind speed).
    """
    fire_probability = float(features.get('fire_probability', 0.0) or 0.0) # 0.0 to 1.0
    temp_c = float(features.get('ambient_temp_c', 25.0) or 25.0)
    humidity = float(features.get('relative_humidity', 50.0) or 50.0)
    wind_kmh = float(features.get('wind_speed_kmh', 10.0) or 10.0)
    smoke_ppm = float(features.get('smoke_density_ppm', 50.0) or 50.0)

    # 1. Computer Vision ResNet18 model score (0-40 pts)
    cv_score = fire_probability * 40.0

    # 2. Temperature Factor (0-20 pts)
    if temp_c > 40.0:
        temp_score = 20.0
    elif temp_c > 30.0:
        temp_score = 10.0 + ((temp_c - 30.0) / 10.0) * 10.0
    elif temp_c > 20.0:
        temp_score = ((temp_c - 20.0) / 10.0) * 10.0
    else:
        temp_score = 2.0

    # 3. Dryness / Low Humidity Factor (0-20 pts)
    # Lower humidity -> higher fire spread
    if humidity < 15.0:
        humidity_score = 20.0
    elif humidity < 30.0:
        humidity_score = 15.0 + ((30.0 - humidity) / 15.0) * 5.0
    elif humidity < 50.0:
        humidity_score = 8.0 + ((50.0 - humidity) / 20.0) * 7.0
    else:
        humidity_score = max(0.0, (100.0 - humidity) / 50.0 * 5.0)

    # 4. Wind spread & Smoke (0-20 pts)
    wind_score = min(12.0, (wind_kmh / 40.0) * 12.0)
    smoke_score = min(8.0, (smoke_ppm / 400.0) * 8.0)
    env_score = wind_score + smoke_score

    raw_score = cv_score + temp_score + humidity_score + env_score
    risk_score = round(min(100.0, max(0.0, raw_score)), 1)

    abnormal_signals = 0
    if fire_probability > 0.80: abnormal_signals += 1
    if temp_c > 35.0: abnormal_signals += 1
    if humidity < 25.0: abnormal_signals += 1
    if wind_kmh > 25.0: abnormal_signals += 1

    severity, confidence = classify_severity(risk_score, abnormal_signals)

    return {
        'hazard_type': 'wildfire',
        'risk_score': risk_score,
        'severity': severity,
        'confidence': round(confidence, 2),
        'abnormal_signals_count': abnormal_signals,
        'breakdown': {
            'resnet18_cv_score': round(cv_score, 1),
            'temperature_score': round(temp_score, 1),
            'dryness_humidity_score': round(humidity_score, 1),
            'wind_smoke_spread_score': round(env_score, 1)
        },
        'recommended_action': get_hazard_action('wildfire', severity)
    }

def calculate_landslide_risk(features: Dict[str, Any]) -> Dict[str, Any]:
    """
    Calculates landslide susceptibility using slope angle, cumulative rainfall, soil saturation, and displacement velocity.
    """
    rainfall_24h = float(features.get('rainfall_24h', 20.0) or 20.0)
    soil_saturation = float(features.get('soil_saturation_pct', 50.0) or 50.0)
    slope_deg = float(features.get('slope_angle_deg', 20.0) or 20.0)
    displacement_mm = float(features.get('displacement_rate_mm_hr', 0.5) or 0.5)

    # 1. Slope vulnerability (0-30 pts)
    # Slopes > 35 deg are high risk
    if slope_deg >= 45.0:
        slope_score = 30.0
    elif slope_deg >= 25.0:
        slope_score = 15.0 + ((slope_deg - 25.0) / 20.0) * 15.0
    else:
        slope_score = (slope_deg / 25.0) * 15.0

    # 2. Cumulative precipitation (0-30 pts)
    rain_score = min(30.0, (rainfall_24h / 200.0) * 30.0)

    # 3. Soil Saturation (0-20 pts)
    soil_score = min(20.0, (soil_saturation / 100.0) * 20.0)

    # 4. Sensor Inclinometer Displacement (0-20 pts)
    displacement_score = min(20.0, (displacement_mm / 5.0) * 20.0)

    raw_score = slope_score + rain_score + soil_score + displacement_score
    risk_score = round(min(100.0, max(0.0, raw_score)), 1)

    abnormal_signals = 0
    if slope_deg > 30.0: abnormal_signals += 1
    if rainfall_24h > 120.0: abnormal_signals += 1
    if soil_saturation > 85.0: abnormal_signals += 1
    if displacement_mm > 3.0: abnormal_signals += 1

    severity, confidence = classify_severity(risk_score, abnormal_signals)

    return {
        'hazard_type': 'landslide',
        'risk_score': risk_score,
        'severity': severity,
        'confidence': round(confidence, 2),
        'abnormal_signals_count': abnormal_signals,
        'breakdown': {
            'slope_topography_score': round(slope_score, 1),
            'rainfall_trigger_score': round(rain_score, 1),
            'soil_saturation_score': round(soil_score, 1),
            'sensor_displacement_score': round(displacement_score, 1)
        },
        'recommended_action': get_hazard_action('landslide', severity)
    }

def classify_severity(risk_score: float, abnormal_signals_count: int) -> Tuple[str, float]:
    """
    Applies transparent severity categorization and confirmation rules to prevent false critical alarms.
    """
    confidence = 0.80 + min(0.18, abnormal_signals_count * 0.05)

    if risk_score >= 81.0:
        # Require at least 2 independent abnormal signals to escalate to CRITICAL
        if abnormal_signals_count >= 2:
            return 'CRITICAL', confidence
        else:
            return 'HIGH', confidence * 0.90 # Downgrade to High with reduced confidence if only 1 signal
    elif risk_score >= 61.0:
        return 'HIGH', confidence
    elif risk_score >= 31.0:
        return 'MODERATE', confidence
    else:
        return 'LOW', confidence

def get_hazard_action(hazard_type: str, severity: str) -> str:
    actions = {
        'flood': {
            'CRITICAL': 'IMMEDIATE EVACUATION: Move to Sector Elevated Shelters. De-energize ground floor circuits.',
            'HIGH': 'FLOOD WARNING: Secure valuables, prepare go-bag, avoid riverfronts and underpasses.',
            'MODERATE': 'FLOOD WATCH: Monitor rainfall radar and local river gauge alerts.',
            'LOW': 'NORMAL: Standard drainage flow observed.'
        },
        'earthquake': {
            'CRITICAL': 'SEISMIC EMERGENCY: Drop, Cover, Hold On! Evacuate high-rises once shaking stops. Beware aftershocks.',
            'HIGH': 'EARTHQUAKE ALERT: Extinguish gas mains, stay away from glass facades.',
            'MODERATE': 'TREMOR ADVISORY: Minor shaking detected. Inspect utility lines.',
            'LOW': 'NORMAL: Micro-seismic activity within baseline levels.'
        },
        'wildfire': {
            'CRITICAL': 'WILDFIRE EVACUATION: Smoke and flame propagation imminent. Follow designated escape corridor North.',
            'HIGH': 'WILDFIRE THREAT: Create defensible perimeter, close all vents, wet down perimeters.',
            'MODERATE': 'FIRE WEATHER WATCH: High ambient heat & winds. Open burning prohibited.',
            'LOW': 'NORMAL: Thermal scans within seasonal norms.'
        },
        'landslide': {
            'CRITICAL': 'LANDSLIDE DANGER: Immediate hillside evacuation. Debris flow alarms active.',
            'HIGH': 'SLOPE INSTABILITY: Avoid steep embankments, monitor cracks in soil or road berms.',
            'MODERATE': 'LANDSLIDE WATCH: Saturated soil alert for mountain cuts.',
            'LOW': 'NORMAL: Slope gradient stable.'
        }
    }
    return actions.get(hazard_type, {}).get(severity, 'Follow standard emergency management protocol.')

def assess_risk(hazard_type: str, features: Dict[str, Any]) -> Dict[str, Any]:
    """
    Unified entry point for multi-hazard risk assessment.
    """
    hazard_type = hazard_type.lower().strip()
    if hazard_type == 'flood':
        return calculate_flood_risk(features)
    elif hazard_type == 'earthquake':
        return calculate_earthquake_risk(features)
    elif hazard_type == 'wildfire':
        return calculate_wildfire_risk(features)
    elif hazard_type == 'landslide':
        return calculate_landslide_risk(features)
    else:
        raise ValueError(f"Unsupported hazard type: {hazard_type}")
