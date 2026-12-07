from flask import Blueprint, request, jsonify
from backend.services.simulation import SCENARIOS, execute_simulation_step

simulation_bp = Blueprint('simulation', __name__)

@simulation_bp.route('/scenarios', methods=['GET'])
def get_scenarios():
    summary = {}
    for k, v in SCENARIOS.items():
        summary[k] = {
            'id': v['id'],
            'title': v['title'],
            'hazard_type': v['hazard_type'],
            'total_steps': len(v['timeline']),
            'latitude': v['latitude'],
            'longitude': v['longitude']
        }
    return jsonify(summary)

@simulation_bp.route('/step', methods=['POST'])
def run_step():
    data = request.get_json() or {}
    scenario_key = data.get('scenario_key', 'flood_ganga_surge')
    step_index = int(data.get('step_index', 0))

    try:
        result = execute_simulation_step(scenario_key, step_index)
        return jsonify({'status': 'success', 'result': result})
    except Exception as e:
        return jsonify({'error': str(e)}), 400
