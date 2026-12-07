/**
 * Disaster Scenario Simulation & Replay Engine Player
 */

const SimulationPlayer = {
  scenarios: {},
  activeScenarioKey: 'flood_ganga_surge',
  currentStepIndex: 0,
  isPlaying: false,
  playTimer: null,

  async init() {
    await this.loadScenarios();
  },

  async loadScenarios() {
    try {
      const res = await fetch('/api/simulation/scenarios');
      this.scenarios = await res.json();
      this.renderScenarioSelector();
    } catch (err) {
      console.error("Failed to load scenarios:", err);
    }
  },

  renderScenarioSelector() {
    const sel = document.getElementById('sim-scenario-select');
    if (!sel) return;

    sel.innerHTML = Object.keys(this.scenarios).map(k => `
      <option value="${k}" ${k === this.activeScenarioKey ? 'selected' : ''}>
        ${this.scenarios[k].title} (${this.scenarios[k].total_steps} Phases)
      </option>
    `).join('');

    sel.addEventListener('change', () => {
      this.activeScenarioKey = sel.value;
      this.currentStepIndex = 0;
      this.updateStepUI();
    });

    this.updateStepUI();
  },

  updateStepUI() {
    const currentScenario = this.scenarios[this.activeScenarioKey];
    if (!currentScenario) return;

    const phaseEl = document.getElementById('sim-phase-title');
    const stepBadgeEl = document.getElementById('sim-step-badge');

    if (stepBadgeEl) {
      stepBadgeEl.textContent = `PHASE ${this.currentStepIndex + 1} OF ${currentScenario.total_steps}`;
    }
  },

  async triggerStep(stepIndex) {
    this.currentStepIndex = stepIndex;
    this.updateStepUI();

    try {
      const res = await fetch('/api/simulation/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario_key: this.activeScenarioKey,
          step_index: this.currentStepIndex
        })
      });

      const data = await res.json();
      if (data.status === 'success') {
        const r = data.result;
        window.showToast(`SIMULATION TICK: ${r.phase.toUpperCase()} (Risk Score: ${r.risk_assessment.risk_score})`, r.risk_assessment.severity === 'CRITICAL' ? 'danger' : 'info');

        // Play tactical sound alert
        if (window.playAlertSound) window.playAlertSound();

        // Refresh Telemetry & Incidents
        if (window.TelemetryStream) {
          await window.TelemetryStream.fetchEvents();
          window.TelemetryStream.selectEvent(r.event_id);
        }
        if (window.IncidentMatrix) {
          window.IncidentMatrix.fetchIncidents();
        }

        // Close modal if open
        const modal = document.getElementById('simulation-modal');
        if (modal) modal.classList.remove('open');
      }
    } catch (err) {
      console.error("Simulation trigger failed:", err);
    }
  },

  nextStep() {
    const currentScenario = this.scenarios[this.activeScenarioKey];
    if (!currentScenario) return;

    const nextIndex = (this.currentStepIndex + 1) % currentScenario.total_steps;
    this.triggerStep(nextIndex);
  },

  prevStep() {
    const currentScenario = this.scenarios[this.activeScenarioKey];
    if (!currentScenario) return;

    const prevIndex = (this.currentStepIndex - 1 + currentScenario.total_steps) % currentScenario.total_steps;
    this.triggerStep(prevIndex);
  }
};

window.SimulationPlayer = SimulationPlayer;
