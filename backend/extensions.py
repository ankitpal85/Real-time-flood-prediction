"""
Shared Flask-SocketIO instance to avoid circular imports across routes and services.
"""

from flask_socketio import SocketIO

socketio = SocketIO(cors_allowed_origins="*", async_mode="threading")


def emit_realtime(event_name: str, payload: dict, room: str = None):
    """Safely emits a Socket.IO event if the server is active."""
    try:
        if room:
            socketio.emit(event_name, payload, to=room)
        else:
            socketio.emit(event_name, payload)
    except Exception:
        pass
