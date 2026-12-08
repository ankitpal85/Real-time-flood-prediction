"""
AegisAlert - Real-Time Disaster Alert & Emergency Response System
Project Launcher & Runner
"""

import os
import sys
import webbrowser
import threading
import time

# Ensure project root is in sys.path
PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

def check_and_install_dependencies():
    print("\n[1/3] Checking environment dependencies...")
    try:
        import flask
        import flask_cors
        import PIL
        import numpy
    except ImportError as e:
        print(f"Missing dependency: {e.name}. Installing requirements...")
        import subprocess
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-r", os.path.join(PROJECT_ROOT, "requirements.txt")])
    print("Dependencies verified: OK.")

def open_browser():
    time.sleep(1.5)
    url = "http://127.0.0.1:5000"
    print(f"\n[3/3] Opening AegisAlert Command Center in your default browser: {url}")
    webbrowser.open(url)

def main():
    print("=" * 70)
    print("  AEGIS ALERT — REAL-TIME DISASTER ALERT & MANAGEMENT SYSTEM")
    print("  Multi-Hazard GIS Command Center & AI Risk Assessment Engine")
    print("=" * 70)

    # 1. Check requirements
    check_and_install_dependencies()

    # 2. Start browser launch thread
    print("\n[2/3] Starting Flask Application Server on http://127.0.0.1:5000 ...")
    threading.Thread(target=open_browser, daemon=True).start()

    # 3. Create and run app with WebSocket (Flask-SocketIO)
    from backend.app import create_app
    from backend.extensions import socketio
    app = create_app()
    socketio.run(app, host="0.0.0.0", port=5000, debug=False, allow_unsafe_werkzeug=True)

if __name__ == "__main__":
    main()
