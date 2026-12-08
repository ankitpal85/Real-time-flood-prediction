from flask import Blueprint, request, jsonify
from datetime import datetime
import uuid
from werkzeug.security import generate_password_hash, check_password_hash
from backend.models.database import get_db_connection

auth_bp = Blueprint('auth', __name__)

VALID_ROLES = {'admin', 'citizen', 'responder'}
USER_PUBLIC_COLS = "id, firebase_uid, name, email, phone, role, latitude, longitude, is_logged_in, last_active, created_at"


def _parse_coords(data):
    try:
        lat = float(data.get('latitude', 25.4358))
        lon = float(data.get('longitude', 81.8463))
        return lat, lon
    except (TypeError, ValueError):
        return 25.4358, 81.8463


@auth_bp.route('/signup', methods=['POST'])
def signup_user():
    """Registers a new role-based account (Commander, Citizen, or Responder)."""
    data = request.get_json() or {}
    name = (data.get('name') or '').strip()
    email = (data.get('email') or '').strip().lower()
    phone = (data.get('phone') or '').strip()
    password = data.get('password') or ''
    role = (data.get('role') or 'citizen').strip().lower()
    lat, lon = _parse_coords(data)

    if not name or not email:
        return jsonify({'status': 'error', 'error': 'Full name and email are required.'}), 400
    if len(password) < 4:
        return jsonify({'status': 'error', 'error': 'Password must be at least 4 characters.'}), 400
    if role not in VALID_ROLES:
        return jsonify({'status': 'error', 'error': 'Invalid role selected.'}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT id FROM users WHERE lower(email) = ?", (email,))
    if cursor.fetchone():
        conn.close()
        return jsonify({'status': 'error', 'error': 'An account with this email already exists. Please sign in instead.'}), 409

    now = datetime.utcnow().isoformat()
    uid = f"local_{uuid.uuid4().hex[:12]}"
    pw_hash = generate_password_hash(password)

    cursor.execute('''
    INSERT INTO users (firebase_uid, name, email, phone, password_hash, role, latitude, longitude, is_logged_in, last_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    ''', (uid, name, email, phone or None, pw_hash, role, lat, lon, now, now))
    user_id = cursor.lastrowid
    conn.commit()

    cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users WHERE id = ?", (user_id,))
    user = dict(cursor.fetchone())
    conn.close()
    return jsonify({'status': 'success', 'user': user}), 201


@auth_bp.route('/login', methods=['POST'])
def login_user():
    """Authenticates an existing user with password and verifies their role."""
    data = request.get_json() or {}
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    requested_role = (data.get('role') or '').strip().lower()

    if not email or not password:
        return jsonify({'status': 'error', 'error': 'Email and password are required.'}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE lower(email) = ?", (email,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return jsonify({'status': 'error', 'error': 'No account found with this email. Please Sign Up first.'}), 401

    user_row = dict(row)
    stored_hash = user_row.get('password_hash')
    if stored_hash:
        if not check_password_hash(stored_hash, password):
            conn.close()
            return jsonify({'status': 'error', 'error': 'Incorrect password. Please try again.'}), 401
    else:
        # Legacy user row without password_hash: set hash on first login
        cursor.execute("UPDATE users SET password_hash = ? WHERE id = ?", (generate_password_hash(password), user_row['id']))

    db_role = (user_row.get('role') or 'citizen').lower()
    if requested_role and requested_role in VALID_ROLES and requested_role != db_role:
        role_names = {'admin': 'Commander', 'citizen': 'Citizen', 'responder': 'Responder'}
        conn.close()
        return jsonify({
            'status': 'error',
            'error': f"This account is registered as {role_names.get(db_role, db_role)}. Select the {role_names.get(db_role, db_role)} role or sign up a new {role_names.get(requested_role, requested_role)} account."
        }), 403

    lat, lon = _parse_coords(data) if ('latitude' in data and 'longitude' in data) else (user_row['latitude'], user_row['longitude'])
    now = datetime.utcnow().isoformat()
    cursor.execute('''
    UPDATE users SET latitude = ?, longitude = ?, is_logged_in = 1, last_active = ? WHERE id = ?
    ''', (lat, lon, now, user_row['id']))
    conn.commit()

    cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users WHERE id = ?", (user_row['id'],))
    user = dict(cursor.fetchone())
    conn.close()
    return jsonify({'status': 'success', 'user': user})


@auth_bp.route('/sync', methods=['POST'])
def sync_firebase_user():
    """
    Syncs authenticated / demo user with the local SQLite user profile and marks them logged in.
    """
    data = request.get_json() or {}
    firebase_uid = data.get('firebase_uid')
    email = (data.get('email') or '').strip().lower()
    name = data.get('name', 'Anonymous User')
    role = (data.get('role') or 'citizen').strip().lower()
    if role not in VALID_ROLES:
        role = 'citizen'
    lat, lon = _parse_coords(data)

    if not email:
        return jsonify({'error': 'Email is required'}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()

    cursor.execute("SELECT id FROM users WHERE lower(email) = ?", (email,))
    existing_user = cursor.fetchone()

    if existing_user:
        cursor.execute('''
        UPDATE users
        SET firebase_uid = COALESCE(?, firebase_uid),
            name = ?,
            role = ?,
            latitude = ?,
            longitude = ?,
            is_logged_in = 1,
            last_active = ?
        WHERE id = ?
        ''', (firebase_uid, name, role, lat, lon, now, existing_user['id']))
        user_id = existing_user['id']
    else:
        cursor.execute('''
        INSERT INTO users (firebase_uid, name, email, password_hash, role, latitude, longitude, is_logged_in, last_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ''', (firebase_uid, name, email, generate_password_hash('password123'), role, lat, lon, now, now))
        user_id = cursor.lastrowid

    conn.commit()

    cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users WHERE id = ?", (user_id,))
    user = dict(cursor.fetchone())
    conn.close()

    return jsonify({
        'status': 'success',
        'user': user
    })

@auth_bp.route('/location', methods=['POST'])
def update_user_location():
    """Updates the logged-in user's coordinates and refreshes last_active timestamp."""
    data = request.get_json() or {}
    user_id = data.get('user_id')
    email = data.get('email')
    try:
        lat = float(data['latitude'])
        lon = float(data['longitude'])
    except (KeyError, TypeError, ValueError):
        return jsonify({'error': 'Valid latitude and longitude are required'}), 400

    now = datetime.utcnow().isoformat()
    conn = get_db_connection()
    cursor = conn.cursor()

    if user_id is not None:
        cursor.execute(
            "UPDATE users SET latitude = ?, longitude = ?, is_logged_in = 1, last_active = ? WHERE id = ?",
            (lat, lon, now, user_id)
        )
    elif email:
        cursor.execute(
            "UPDATE users SET latitude = ?, longitude = ?, is_logged_in = 1, last_active = ? WHERE email = ?",
            (lat, lon, now, email)
        )
    else:
        conn.close()
        return jsonify({'error': 'user_id or email is required'}), 400

    conn.commit()
    if user_id is not None:
        cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users WHERE id = ?", (user_id,))
    else:
        cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users WHERE email = ?", (email,))
    row = cursor.fetchone()
    conn.close()

    if not row:
        return jsonify({'error': 'User not found'}), 404
    return jsonify({'status': 'success', 'user': dict(row)})

@auth_bp.route('/logout', methods=['POST'])
def logout_user():
    """Marks a user as logged out so they no longer receive active session alerts."""
    data = request.get_json() or {}
    user_id = data.get('user_id')
    email = data.get('email')
    conn = get_db_connection()
    cursor = conn.cursor()
    if user_id is not None:
        cursor.execute("UPDATE users SET is_logged_in = 0 WHERE id = ?", (user_id,))
    elif email:
        cursor.execute("UPDATE users SET is_logged_in = 0 WHERE email = ?", (email,))
    conn.commit()
    conn.close()
    return jsonify({'status': 'success'})

@auth_bp.route('/profile/<int:user_id>', methods=['GET'])
def get_user_profile(user_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    conn.close()

    if not row:
        return jsonify({'error': 'User not found'}), 404
    return jsonify(dict(row))

@auth_bp.route('/users', methods=['GET'])
def list_users():
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(f"SELECT {USER_PUBLIC_COLS} FROM users")
    users = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify(users)
