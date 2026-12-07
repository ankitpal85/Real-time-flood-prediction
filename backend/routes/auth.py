from flask import Blueprint, request, jsonify
from datetime import datetime
from backend.models.database import get_db_connection

auth_bp = Blueprint('auth', __name__)

@auth_bp.route('/sync', methods=['POST'])
def sync_firebase_user():
    """
    Syncs authenticated Firebase user with the local SQLite user profile and returns role and permissions.
    """
    data = request.get_json() or {}
    firebase_uid = data.get('firebase_uid')
    email = data.get('email')
    name = data.get('name', 'Anonymous User')
    role = data.get('role', 'citizen') # 'citizen', 'responder', 'admin'
    lat = float(data.get('latitude', 25.4358))
    lon = float(data.get('longitude', 81.8463))

    if not email:
        return jsonify({'error': 'Email is required'}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()

    cursor.execute("SELECT id, firebase_uid, name, email, role, latitude, longitude FROM users WHERE email = ?", (email,))
    existing_user = cursor.fetchone()

    if existing_user:
        # Update user
        cursor.execute('''
        UPDATE users SET firebase_uid = COALESCE(?, firebase_uid), name = ?, role = ?, latitude = ?, longitude = ?
        WHERE id = ?
        ''', (firebase_uid, name, role, lat, lon, existing_user['id']))
        user_id = existing_user['id']
    else:
        cursor.execute('''
        INSERT INTO users (firebase_uid, name, email, role, latitude, longitude, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', (firebase_uid, name, email, role, lat, lon, now))
        user_id = cursor.lastrowid

    conn.commit()
    
    cursor.execute("SELECT id, firebase_uid, name, email, role, latitude, longitude, created_at FROM users WHERE id = ?", (user_id,))
    user = dict(cursor.fetchone())
    conn.close()

    return jsonify({
        'status': 'success',
        'user': user
    })

@auth_bp.route('/profile/<int:user_id>', methods=['GET'])
def get_user_profile(user_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT id, firebase_uid, name, email, role, latitude, longitude, created_at FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    conn.close()

    if not row:
        return jsonify({'error': 'User not found'}), 404
    return jsonify(dict(row))

@auth_bp.route('/users', methods=['GET'])
def list_users():
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT id, firebase_uid, name, email, role, latitude, longitude, created_at FROM users")
    users = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(users)
