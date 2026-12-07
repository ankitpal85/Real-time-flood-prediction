import unittest
from backend.services.risk_engine import assess_risk, calculate_flood_risk, calculate_earthquake_risk, calculate_wildfire_risk, calculate_landslide_risk
from backend.services.wildfire_vision import analyze_wildfire_image
from PIL import Image
import io

class TestRiskEngine(unittest.TestCase):
    def test_flood_risk_critical(self):
        features = {
            'rainfall_1h': 85.0,
            'rainfall_24h': 190.0,
            'water_level': 86.0,
            'danger_mark': 84.73,
            'water_level_rate': 0.25,
            'soil_moisture': 95.0,
            'forecast_rainfall': 120.0
        }
        res = calculate_flood_risk(features)
        self.assertGreaterEqual(res['risk_score'], 80.0)
        self.assertEqual(res['severity'], 'CRITICAL')
        self.assertGreaterEqual(res['abnormal_signals_count'], 2)

    def test_earthquake_risk_high(self):
        features = {
            'magnitude': 6.2,
            'depth_km': 10.0,
            'distance_km': 20.0,
            'pga_g': 0.18
        }
        res = calculate_earthquake_risk(features)
        self.assertGreaterEqual(res['risk_score'], 60.0)
        self.assertIn(res['severity'], ['HIGH', 'CRITICAL'])

    def test_wildfire_risk(self):
        features = {
            'fire_probability': 0.90,
            'ambient_temp_c': 42.0,
            'relative_humidity': 18.0,
            'wind_speed_kmh': 35.0,
            'smoke_density_ppm': 350.0
        }
        res = calculate_wildfire_risk(features)
        self.assertGreaterEqual(res['risk_score'], 70.0)
        self.assertIn(res['severity'], ['HIGH', 'CRITICAL'])

    def test_wildfire_image_cv(self):
        # Create a red flame synthetic patch
        img = Image.new('RGB', (100, 100), color=(255, 60, 20))
        img_bytes = io.BytesIO()
        img.save(img_bytes, format='JPEG')
        result = analyze_wildfire_image(img_bytes.getvalue())
        self.assertGreater(result['fire_probability'], 0.5)

if __name__ == '__main__':
    unittest.main()
