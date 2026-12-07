from flask import Blueprint, request, jsonify
import base64
from backend.services.wildfire_vision import analyze_wildfire_image
from backend.services.risk_engine import calculate_wildfire_risk

wildfire_bp = Blueprint('wildfire', __name__)

@wildfire_bp.route('/analyze-image', methods=['POST'])
def analyze_image():
    """
    Accepts raw multipart file or base64 data, runs ResNet18-WildfireNet inference, and fuses with ambient meteorological data.
    """
    file_bytes = None
    filename = "satellite_capture.jpg"

    if 'image' in request.files:
        file = request.files['image']
        filename = file.filename
        file_bytes = file.read()
    elif request.is_json and 'image_base64' in request.json:
        b64_str = request.json['image_base64']
        if ',' in b64_str:
            b64_str = b64_str.split(',')[1]
        file_bytes = base64.b64decode(b64_str)
    
    if not file_bytes:
        return jsonify({'error': 'No image data provided'}), 400

    try:
        cv_result = analyze_wildfire_image(file_bytes, filename)

        # Environmental fusion
        ambient_temp = float(request.form.get('ambient_temp_c') or (request.json.get('ambient_temp_c') if request.is_json else 38.0) or 38.0)
        relative_humidity = float(request.form.get('relative_humidity') or (request.json.get('relative_humidity') if request.is_json else 22.0) or 22.0)
        wind_speed = float(request.form.get('wind_speed_kmh') or (request.json.get('wind_speed_kmh') if request.is_json else 28.0) or 28.0)
        smoke_ppm = float(request.form.get('smoke_density_ppm') or (request.json.get('smoke_density_ppm') if request.is_json else 300.0) or 300.0)

        fused_features = {
            'fire_probability': cv_result['fire_probability'],
            'ambient_temp_c': ambient_temp,
            'relative_humidity': relative_humidity,
            'wind_speed_kmh': wind_speed,
            'smoke_density_ppm': smoke_ppm
        }

        risk_assessment = calculate_wildfire_risk(fused_features)

        return jsonify({
            'status': 'success',
            'cv_analysis': cv_result,
            'fused_environmental_features': fused_features,
            'risk_assessment': risk_assessment
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 400
