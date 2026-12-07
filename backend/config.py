import os

class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY', 'aegisalert-super-tactical-secret-key-2026')
    DATABASE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'disaster_system.db')
    FRONTEND_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'frontend')
    CORS_HEADERS = 'Content-Type'
