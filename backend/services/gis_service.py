"""
GIS & Geo-Spatial Service
Provides Haversine distance calculations, affected user targeting, and emergency facility POIs.
"""

import math
from typing import List, Dict, Any

def haversine_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """
    Computes great-circle distance between two points in kilometers.
    """
    R = 6371.0 # Earth radius in km
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (math.sin(delta_phi / 2.0) ** 2 +
         math.cos(phi1) * math.cos(phi2) * (math.sin(delta_lambda / 2.0) ** 2))
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(R * c, 2)

# Emergency Facilities Data (Prayagraj & Surrounding Sectors)
EMERGENCY_FACILITIES = [
    {
        'id': 'FAC-HOSP-01',
        'type': 'hospital',
        'name': 'SRN Apex Trauma & Emergency Medical Center',
        'latitude': 25.4380,
        'longitude': 81.8490,
        'capacity_beds': 450,
        'status': 'OPERATIONAL',
        'phone': '+91 532 2450123'
    },
    {
        'id': 'FAC-HOSP-02',
        'type': 'hospital',
        'name': 'Tej Bahadur Sapru District Hospital',
        'latitude': 25.4520,
        'longitude': 81.8380,
        'capacity_beds': 300,
        'status': 'OPERATIONAL',
        'phone': '+91 532 2450456'
    },
    {
        'id': 'FAC-SHELTER-01',
        'type': 'shelter',
        'name': 'Sector 4 High-Ground Community Shelter Alpha',
        'latitude': 25.4550,
        'longitude': 81.8650,
        'capacity_people': 1200,
        'status': 'READY_ACTIVE',
        'supplies': 'Food, Clean Water, Emergency Power Generator'
    },
    {
        'id': 'FAC-SHELTER-02',
        'type': 'shelter',
        'name': 'Naini Industrial High School Relief Camp',
        'latitude': 25.3980,
        'longitude': 81.8720,
        'capacity_people': 800,
        'status': 'READY_ACTIVE',
        'supplies': 'Medical Aid, Blankets, Sanitation'
    },
    {
        'id': 'FAC-FIRE-01',
        'type': 'fire_station',
        'name': 'Central Fire & Disaster Rapid Deployment Depot',
        'latitude': 25.4410,
        'longitude': 81.8290,
        'units_available': 8,
        'status': 'STANDBY_ALERT'
    },
    {
        'id': 'FAC-NDRF-01',
        'type': 'rescue_base',
        'name': 'NDRF 11th Battalion Water Rescue Station',
        'latitude': 25.4310,
        'longitude': 81.8750,
        'zodiac_boats': 12,
        'divers_on_duty': 24,
        'status': 'DEPLOYED'
    }
]

def get_nearby_facilities(lat: float, lon: float, max_radius_km: float = 15.0) -> List[Dict[str, Any]]:
    """
    Finds all emergency facilities within the specified radius.
    """
    results = []
    for facility in EMERGENCY_FACILITIES:
        dist = haversine_distance_km(lat, lon, facility['latitude'], facility['longitude'])
        if dist <= max_radius_km:
            facility_copy = facility.copy()
            facility_copy['distance_km'] = dist
            results.append(facility_copy)
    return sorted(results, key=lambda x: x['distance_km'])

def find_affected_users(users: List[Dict[str, Any]], event_lat: float, event_lon: float, radius_km: float) -> List[Dict[str, Any]]:
    """
    Filters users that fall within the hazard's affected radius.
    """
    affected = []
    for user in users:
        u_lat = user.get('latitude', 0.0)
        u_lon = user.get('longitude', 0.0)
        dist = haversine_distance_km(event_lat, event_lon, u_lat, u_lon)
        if dist <= radius_km:
            user_info = dict(user)
            user_info['distance_to_epicenter_km'] = dist
            affected.append(user_info)
    return affected
