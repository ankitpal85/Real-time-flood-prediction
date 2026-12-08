import os
import sys
import gzip
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from flask import Flask, send_from_directory, jsonify, request
from flask_cors import CORS
from flask_socketio import join_room
from backend.config import Config
from backend.extensions import socketio
from backend.models.database import init_db
from backend.routes.auth import auth_bp
from backend.routes.events import events_bp
from backend.routes.alerts import alerts_bp
from backend.routes.incidents import incidents_bp
from backend.routes.simulation import simulation_bp
from backend.routes.wildfire import wildfire_bp
from backend.routes.flood import flood_bp
from backend.routes.analytics import analytics_bp

def create_app():
    # Initialize DB schema
    init_db()

    app = Flask(__name__, static_folder=os.path.join(Config.FRONTEND_DIR, 'static'), template_folder=Config.FRONTEND_DIR)
    app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 300
    CORS(app, resources={r"/api/*": {"origins": "*"}})
    socketio.init_app(app)

    @app.after_request
    def compress_response(response):
        accept_enc = request.headers.get('Accept-Encoding', '')
        if (
            'gzip' not in accept_enc.lower()
            or response.status_code < 200
            or response.status_code >= 300
            or 'Content-Encoding' in response.headers
        ):
            return response
        ct = (response.content_type or '').lower()
        if not any(t in ct for t in ('application/json', 'text/html', 'text/css', 'javascript')):
            return response
        response.direct_passthrough = False
        data = response.get_data()
        if len(data) < 512:
            return response
        compressed = gzip.compress(data, compresslevel=5)
        response.set_data(compressed)
        response.headers['Content-Encoding'] = 'gzip'
        response.headers['Content-Length'] = len(compressed)
        response.headers['Vary'] = 'Accept-Encoding'
        return response

    # Register Blueprints
    app.register_blueprint(auth_bp, url_prefix='/api/auth')
    app.register_blueprint(events_bp, url_prefix='/api/events')
    app.register_blueprint(alerts_bp, url_prefix='/api/alerts')
    app.register_blueprint(incidents_bp, url_prefix='/api/incidents')
    app.register_blueprint(simulation_bp, url_prefix='/api/simulation')
    app.register_blueprint(wildfire_bp, url_prefix='/api/wildfire')
    app.register_blueprint(flood_bp, url_prefix='/api/flood')
    app.register_blueprint(analytics_bp, url_prefix='/api/analytics')

    @app.route('/')
    def serve_frontend():
        resp = send_from_directory(Config.FRONTEND_DIR, 'index.html', max_age=0)
        resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
        return resp

    @app.route('/health')
    def health_check():
        return jsonify({'status': 'ONLINE', 'system': 'AegisAlert Real-Time Disaster Engine', 'version': '1.0.0'})

    @app.route('/<path:path>')
    def serve_static_files(path):
        if path.startswith('api/'):
            return jsonify({'status': 'error', 'error': 'API endpoint not found'}), 404
        full_path = os.path.join(Config.FRONTEND_DIR, path)
        if os.path.exists(full_path):
            return send_from_directory(Config.FRONTEND_DIR, path)
        resp = send_from_directory(Config.FRONTEND_DIR, 'index.html', max_age=0)
        resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
        return resp

    return app


@socketio.on('register_user')
def handle_register_user(data):
    """Joins WebSocket rooms for targeted <100ms user & role push."""
    data = data or {}
    user_id = data.get('user_id')
    role = (data.get('role') or '').strip().lower()
    if user_id is not None:
        join_room(f"user_{user_id}")
    if role in ('admin', 'citizen', 'responder'):
        join_room(f"role_{role}")


if __name__ == '__main__':
    app = create_app()
    print("=" * 60)
    print(" [AEGIS ALERT] Tactical Command & Disaster Alert Server Starting")
    print(" Access Web Dashboard: http://127.0.0.1:5000")
    print("=" * 60)
    socketio.run(app, host='0.0.0.0', port=5000, debug=False, allow_unsafe_werkzeug=True)
