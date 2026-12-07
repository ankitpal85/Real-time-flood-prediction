/**
 * ML Evaluation & System Analytics Controller (PRD Section 15)
 */

const EvaluationAnalytics = {
  metrics: null,

  async init() {
    await this.fetchMetrics();
  },

  async fetchMetrics() {
    try {
      const res = await fetch('/api/analytics/metrics');
      this.metrics = await res.json();
      this.renderAnalytics();
    } catch (err) {
      console.error("Failed to load analytics metrics:", err);
    }
  },

  renderAnalytics() {
    if (!this.metrics) return;

    const ml = this.metrics.ml_evaluations;
    const sys = this.metrics.system_performance;

    // Model Performance Cards
    const modelsContainer = document.getElementById('ml-models-breakdown-container');
    if (modelsContainer) {
      modelsContainer.innerHTML = Object.keys(ml).map(k => {
        const m = ml[k];
        const cm = m.confusion_matrix;
        const displayName = k.replace(/_/g, ' ').toUpperCase();

        return `
          <div class="studio-panel">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <h3 style="font-size: 14px; font-weight: 700; color: #fff;">${displayName}</h3>
              <span class="panel-badge">INFERENCE: ${m.mean_inference_time_ms} ms</span>
            </div>

            <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 6px;">
              <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 4px; text-align: center;">
                <div style="font-size: 10px; color: #94a3b8; font-family: 'JetBrains Mono', monospace;">ACCURACY</div>
                <div style="font-size: 18px; font-weight: 800; color: #10b981; font-family: 'JetBrains Mono', monospace;">${(m.accuracy * 100).toFixed(1)}%</div>
              </div>
              <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 4px; text-align: center;">
                <div style="font-size: 10px; color: #94a3b8; font-family: 'JetBrains Mono', monospace;">PRECISION</div>
                <div style="font-size: 18px; font-weight: 800; color: #38bdf8; font-family: 'JetBrains Mono', monospace;">${(m.precision * 100).toFixed(1)}%</div>
              </div>
              <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 4px; text-align: center;">
                <div style="font-size: 10px; color: #94a3b8; font-family: 'JetBrains Mono', monospace;">RECALL</div>
                <div style="font-size: 18px; font-weight: 800; color: #f59e0b; font-family: 'JetBrains Mono', monospace;">${(m.recall * 100).toFixed(1)}%</div>
              </div>
              <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 4px; text-align: center;">
                <div style="font-size: 10px; color: #94a3b8; font-family: 'JetBrains Mono', monospace;">F1-SCORE</div>
                <div style="font-size: 18px; font-weight: 800; color: #a855f7; font-family: 'JetBrains Mono', monospace;">${(m.f1_score * 100).toFixed(1)}%</div>
              </div>
            </div>

            <div style="margin-top: 10px;">
              <div style="font-size: 11px; font-weight: 600; color: #94a3b8; margin-bottom: 4px;">CONFUSION MATRIX</div>
              <div class="confusion-matrix-grid">
                <div class="cm-cell true-pos">True Positive: ${cm[0][0]}</div>
                <div class="cm-cell">False Positive: ${cm[0][1]}</div>
                <div class="cm-cell">False Negative: ${cm[1][0]}</div>
                <div class="cm-cell true-neg">True Negative: ${cm[1][1]}</div>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    // System KPI numbers
    const latEl = document.getElementById('kpi-det-latency');
    if (latEl) latEl.textContent = `${sys.detection_to_alert_avg_ms} ms`;

    const fpEl = document.getElementById('kpi-false-pos');
    if (fpEl) fpEl.textContent = `${sys.false_positive_rate_pct}%`;

    const supEl = document.getElementById('kpi-duplicate-sup');
    if (supEl) supEl.textContent = `${sys.duplicate_alert_suppression_pct}%`;

    const uptimeEl = document.getElementById('kpi-uptime');
    if (uptimeEl) uptimeEl.textContent = `${sys.iot_sensor_uptime_pct}%`;
  }
};

window.EvaluationAnalytics = EvaluationAnalytics;
