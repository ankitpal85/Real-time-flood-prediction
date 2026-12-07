import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from flask import Flask, send_from_directory, jsonify
from flask_cors import CORS
from backend.config import Config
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
    CORS(app, resources={r"/api/*": {"origins": "*"}})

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
        return send_from_directory(Config.FRONTEND_DIR, 'index.html')

    @app.route('/health')
    def health_check():
        return jsonify({'status': 'ONLINE', 'system': 'AegisAlert Real-Time Disaster Engine', 'version': '1.0.0'})

    @app.route('/<path:path>')
    def serve_static_files(path):
        full_path = os.path.join(Config.FRONTEND_DIR, path)
        if os.path.exists(full_path):
            return send_from_directory(Config.FRONTEND_DIR, path)
        return send_from_directory(Config.FRONTEND_DIR, 'index.html')

    return app

if __name__ == '__main__':
    app = create_app()
    print("=" * 60)
    print(" [AEGIS ALERT] Tactical Command & Disaster Alert Server Starting")
    print(" Access Web Dashboard: http://127.0.0.1:5000")
    print("=" * 60)
    app.run(host='0.0.0.0', port=5000, debug=True)
