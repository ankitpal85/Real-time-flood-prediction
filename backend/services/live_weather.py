"""
Live Climatic Data Service for Prayagraj (Ganga-Yamuna Basin)
Fetches real-time weather data using API keys from .env with fallback chain:
OpenWeatherMap -> WeatherAPI.com -> Visual Crossing -> Simulated fallback.
"""

import os
import time
from datetime import datetime
from typing import Dict, Any, Optional
import logging
import requests

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

logger = logging.getLogger(__name__)
_http_session = requests.Session()
API_TIMEOUT_SECONDS = 3.5

PRAYAGRAJ_LAT = 25.4358
PRAYAGRAJ_LON = 81.8463

# Major Indian cities with coordinates for live flood monitoring
INDIAN_CITIES = {
    'Prayagraj': {'lat': 25.4358, 'lon': 81.8463, 'river': 'Ganga & Yamuna', 'danger_mark': 84.73, 'warning_mark': 83.73},
    'Varanasi': {'lat': 25.3176, 'lon': 82.9739, 'river': 'Ganga', 'danger_mark': 72.50, 'warning_mark': 71.50},
    'Patna': {'lat': 25.5941, 'lon': 85.1376, 'river': 'Ganga', 'danger_mark': 50.45, 'warning_mark': 49.45},
    'Kolkata': {'lat': 22.5726, 'lon': 88.3639, 'river': 'Hooghly', 'danger_mark': 6.50, 'warning_mark': 5.50},
    'Guwahati': {'lat': 26.1445, 'lon': 91.7362, 'river': 'Brahmaputra', 'danger_mark': 51.50, 'warning_mark': 50.50},
    'Delhi': {'lat': 28.6139, 'lon': 77.2090, 'river': 'Yamuna', 'danger_mark': 206.00, 'warning_mark': 204.00},
    'Chennai': {'lat': 13.0827, 'lon': 80.2707, 'river': 'Cooum & Adyar', 'danger_mark': 2.50, 'warning_mark': 1.50},
    'Mumbai': {'lat': 19.0760, 'lon': 72.8777, 'river': 'Mithi River', 'danger_mark': 4.50, 'warning_mark': 3.50},
    'Bengaluru': {'lat': 12.9716, 'lon': 77.5946, 'river': 'Vrishabhavathi', 'danger_mark': 2.50, 'warning_mark': 1.50},
    'Hyderabad': {'lat': 17.3850, 'lon': 78.4867, 'river': 'Musi River', 'danger_mark': 5.00, 'warning_mark': 4.00},
    'Ahmedabad': {'lat': 23.0225, 'lon': 72.5714, 'river': 'Sabarmati', 'danger_mark': 6.00, 'warning_mark': 5.00},
    'Lucknow': {'lat': 26.8467, 'lon': 80.9462, 'river': 'Gomti', 'danger_mark': 115.00, 'warning_mark': 114.00},
}

OPENWEATHER_KEY = os.getenv("open_weather_api", "")
WEATHERAPI_KEY = os.getenv("weather_api_key", "")
VISUALCROSSING_KEY = os.getenv("Visual_crossing_api_key", "")

# Cache for live data keyed by rounded coordinates (avoid hammering the API)
_live_cache: Dict[tuple, Dict[str, Any]] = {}
CACHE_TTL_SECONDS = 300  # 5 minutes


def _cache_key(lat: float, lon: float) -> tuple:
    return (round(lat, 3), round(lon, 3))


def _get_cached(lat: float, lon: float) -> Optional[Dict[str, Any]]:
    entry = _live_cache.get(_cache_key(lat, lon))
    if not entry:
        return None
    if (time.time() - entry['ts']) >= CACHE_TTL_SECONDS:
        return None
    return dict(entry['data'])


def _store_cache(lat: float, lon: float, result: Dict[str, Any]) -> None:
    _live_cache[_cache_key(lat, lon)] = {'ts': time.time(), 'data': dict(result)}


def _fetch_openweathermap(lat: float, lon: float) -> Optional[Dict[str, Any]]:
    """Fetch current weather from OpenWeatherMap (onecall includes rain)."""
    if not OPENWEATHER_KEY:
        return None
    try:
        url = "https://api.openweathermap.org/data/2.5/weather"
        params = {
            "lat": lat,
            "lon": lon,
            "appid": OPENWEATHER_KEY,
            "units": "metric",
        }
        resp = _http_session.get(url, params=params, timeout=API_TIMEOUT_SECONDS)
        resp.raise_for_status()
        data = resp.json()

        # OpenWeatherMap current weather: rain.1h = rain volume for last hour (mm)
        rain_obj = data.get("rain", {}) or {}
        rainfall_1h = rain_obj.get("1h") or 0.0
        rainfall_1h = float(rainfall_1h)
        # Also check snow just in case
        snow_obj = data.get("snow", {}) or {}
        rainfall_1h += float(snow_obj.get("1h") or 0.0)

        main = data.get("main", {}) or {}
        wind = data.get("wind", {}) or {}

        result = {
            "source": "openweathermap-live",
            "latitude": lat,
            "longitude": lon,
            "timestamp": datetime.utcnow().isoformat(),
            "rainfall_1h": round(rainfall_1h, 2),
            "rainfall_24h": round(rainfall_1h * 3.0, 2),  # estimate 24h
            "temperature_c": round(float(main.get("temp") or 30.0), 1),
            "relative_humidity": round(float(main.get("humidity") or 60.0), 1),
            "wind_speed_kmh": round(float(wind.get("speed") or 0.0) * 3.6, 1),  # m/s to km/h
            "api_status": "live",
        }
        return result
    except Exception as e:
        logger.warning("OpenWeatherMap failed: %s", e)
        return None


def _fetch_weatherapi(lat: float, lon: float) -> Optional[Dict[str, Any]]:
    """Fetch current weather from WeatherAPI.com."""
    if not WEATHERAPI_KEY:
        return None
    try:
        url = "https://api.weatherapi.com/v1/current.json"
        params = {
            "key": WEATHERAPI_KEY,
            "q": f"{lat},{lon}",
            "aqi": "no",
        }
        resp = _http_session.get(url, params=params, timeout=API_TIMEOUT_SECONDS)
        resp.raise_for_status()
        data = resp.json()

        current = data.get("current", {})
        precip_mm = current.get("precip_mm") or 0.0
        precip_mm = float(precip_mm)
        temp_c = current.get("temp_c") or 30.0
        temp_c = float(temp_c)
        humidity = current.get("humidity") or 60.0
        humidity = float(humidity)
        wind_kph = current.get("wind_kph") or 10.0
        wind_kph = float(wind_kph)

        result = {
            "source": "weatherapi-live",
            "latitude": lat,
            "longitude": lon,
            "timestamp": datetime.utcnow().isoformat(),
            "rainfall_1h": round(precip_mm, 2),
            "rainfall_24h": round(precip_mm * 3.0, 2),  # estimate 24h
            "temperature_c": round(temp_c, 1),
            "relative_humidity": round(humidity, 1),
            "wind_speed_kmh": round(wind_kph, 1),
            "api_status": "live",
        }
        return result
    except Exception as e:
        logger.warning("WeatherAPI.com failed: %s", e)
        return None


def _fetch_visualcrossing(lat: float, lon: float) -> Optional[Dict[str, Any]]:
    """Fetch current weather from Visual Crossing."""
    if not VISUALCROSSING_KEY:
        return None
    try:
        url = f"https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/{lat},{lon}/today"
        params = {
            "key": VISUALCROSSING_KEY,
            "unitGroup": "metric",
            "include": "current",
        }
        resp = _http_session.get(url, params=params, timeout=API_TIMEOUT_SECONDS)
        resp.raise_for_status()
        data = resp.json()

        current = data.get("currentConditions", {}) or {}
        precip = current.get("precip") or 0.0
        precip = float(precip)
        temp = current.get("temp") or 30.0
        temp = float(temp)
        humidity = current.get("humidity") or 60.0
        humidity = float(humidity)
        wind = current.get("windspeed") or 10.0
        wind = float(wind)

        result = {
            "source": "visualcrossing-live",
            "latitude": lat,
            "longitude": lon,
            "timestamp": datetime.utcnow().isoformat(),
            "rainfall_1h": round(precip, 2),
            "rainfall_24h": round(precip * 3.0, 2),
            "temperature_c": round(temp, 1),
            "relative_humidity": round(humidity, 1),
            "wind_speed_kmh": round(wind, 1),
            "api_status": "live",
        }
        return result
    except Exception as e:
        logger.warning("Visual Crossing failed: %s", e)
        return None


def fetch_live_weather(lat: float = PRAYAGRAJ_LAT, lon: float = PRAYAGRAJ_LON, force_refresh: bool = False) -> Dict[str, Any]:
    """
    Fetch live weather data for given coordinates using the fallback chain.
    Returns rainfall (mm/h), temperature, humidity, wind.
    Falls back to simulated data when all APIs fail.
    """
    if not force_refresh:
        cached = _get_cached(lat, lon)
        if cached is not None:
            return cached

    # Try APIs in order
    fetchers = [
        _fetch_openweathermap,
        _fetch_weatherapi,
        _fetch_visualcrossing,
    ]

    result = None
    for fetcher in fetchers:
        try:
            result = fetcher(lat, lon)
            if result is not None:
                break
        except Exception as e:
            logger.warning("Fetcher %s errored: %s", fetcher.__name__, e)

    if result is None:
        logger.warning("All weather APIs unavailable, using simulated fallback")
        result = {
            "source": "simulated-fallback",
            "latitude": lat,
            "longitude": lon,
            "timestamp": datetime.utcnow().isoformat(),
            "rainfall_1h": 45.0,
            "rainfall_24h": 110.0,
            "temperature_c": 32.0,
            "relative_humidity": 78.0,
            "wind_speed_kmh": 14.0,
            "api_status": "fallback",
        }

    _store_cache(lat, lon, result)
    return result


def get_city_config(city_name: str) -> Dict[str, Any]:
    """Returns coordinates and danger/warning marks for a given Indian city."""
    city = INDIAN_CITIES.get(city_name, INDIAN_CITIES['Prayagraj'])
    return {
        'name': city_name,
        'lat': city['lat'],
        'lon': city['lon'],
        'river': city['river'],
        'danger_mark': city['danger_mark'],
        'warning_mark': city['warning_mark'],
    }


def get_live_flood_features(lat: float = PRAYAGRAJ_LAT, lon: float = PRAYAGRAJ_LON,
                            city_name: Optional[str] = None, force_refresh: bool = False) -> Dict[str, Any]:
    """
    Build complete flood prediction features from live weather data.
    Combines live rainfall with estimated river water level.
    If city_name is provided, uses that city's danger/warning marks.
    """
    weather = fetch_live_weather(lat, lon, force_refresh=force_refresh)

    # Determine danger/warning marks
    if city_name and city_name in INDIAN_CITIES:
        danger_mark = INDIAN_CITIES[city_name]['danger_mark']
        warning_mark = INDIAN_CITIES[city_name]['warning_mark']
    else:
        danger_mark = 84.73
        warning_mark = 83.73

    # Estimate water level from live rainfall (base level varies by city)
    base_level = 82.0
    if city_name and city_name in INDIAN_CITIES:
        # Use danger mark as reference for base level estimate
        base_level = danger_mark - 3.0

    water_level = _estimate_water_level(weather["rainfall_1h"], weather["rainfall_24h"], base_level)

    # Estimate rate of rise from rainfall intensity
    rainfall = weather["rainfall_1h"]
    if rainfall > 70:
        rate = 0.22 + (rainfall - 70) * 0.002
    elif rainfall > 40:
        rate = 0.12 + (rainfall - 40) * 0.003
    else:
        rate = 0.02 + rainfall * 0.002
    rate = round(min(rate, 0.35), 3)

    soil_moisture = min(98.0, 50.0 + (weather["rainfall_24h"] / 200.0) * 40.0)
    forecast_rain = weather["rainfall_24h"] * 0.6
    dam_discharge = 350000.0  # baseline; would come from reservoir telemetry

    return {
        "source": weather["source"],
        "api_status": weather["api_status"],
        "timestamp": weather["timestamp"],
        "latitude": lat,
        "longitude": lon,
        "city_name": city_name,
        "water_level": round(water_level, 2),
        "danger_mark": danger_mark,
        "warning_mark": warning_mark,
        "water_level_rate": rate,
        "rainfall_1h": weather["rainfall_1h"],
        "rainfall_24h": weather["rainfall_24h"],
        "forecast_rainfall": round(forecast_rain, 1),
        "soil_moisture": round(soil_moisture, 1),
        "dam_discharge_cusecs": dam_discharge,
        "temperature_c": weather["temperature_c"],
        "relative_humidity": weather["relative_humidity"],
        "wind_speed_kmh": weather["wind_speed_kmh"],
    }


def _estimate_water_level(rainfall_1h: float, rainfall_24h: float, base_level: float = 82.0) -> float:
    """
    Estimate current river water level from rainfall.
    Base level varies by city; rises with intense rain.
    """
    rise_1h = min(2.5, (rainfall_1h / 100.0) * 2.5)
    rise_24h = min(3.0, (rainfall_24h / 300.0) * 3.0)
    return base_level + rise_1h + rise_24h
