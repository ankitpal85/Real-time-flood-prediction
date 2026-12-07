/**
 * AI Wildfire Vision Studio Controller (ResNet18 Satellite/Drone Analyzer)
 */

const WildfireStudio = {
  currentImageBase64: null,
  currentAnalysis: null,

  init() {
    this.setupDropzone();
    this.setupSliders();
    this.loadPreset('active_fire');
  },

  setupDropzone() {
    const dropzone = document.getElementById('wildfire-dropzone');
    const fileInput = document.getElementById('wildfire-file-input');

    if (!dropzone || !fileInput) return;

    dropzone.addEventListener('click', () => fileInput.click());

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files.length > 0) {
        this.handleFile(e.dataTransfer.files[0]);
      }
    });

    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) {
        this.handleFile(e.target.files[0]);
      }
    });
  },

  handleFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      this.currentImageBase64 = e.target.result;
      this.previewImage(this.currentImageBase64);
      this.runInference();
    };
    reader.readAsDataURL(file);
  },

  loadPreset(type) {
    // Generate synthetic tactical satellite presets on canvas
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');

    if (type === 'active_fire') {
      // Dark canopy background
      ctx.fillStyle = '#1e3a1e';
      ctx.fillRect(0, 0, 400, 300);
      
      // River stripe
      ctx.fillStyle = '#0f2b46';
      ctx.fillRect(0, 180, 400, 40);

      // Intense flame patch
      const grad = ctx.createRadialGradient(220, 120, 5, 220, 120, 70);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.2, '#ffea00');
      grad.addColorStop(0.5, '#ff3700');
      grad.addColorStop(0.8, '#aa1000');
      grad.addColorStop(1, 'rgba(40,10,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(220, 120, 70, 0, Math.PI * 2);
      ctx.fill();

      // Smoke plume
      ctx.fillStyle = 'rgba(180, 190, 200, 0.45)';
      ctx.beginPath();
      ctx.ellipse(280, 90, 90, 40, -Math.PI / 6, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'smoke_haze') {
      ctx.fillStyle = '#2d4a22';
      ctx.fillRect(0, 0, 400, 300);
      ctx.fillStyle = 'rgba(210, 215, 220, 0.6)';
      ctx.beginPath();
      ctx.arc(180, 140, 110, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Clear healthy canopy
      ctx.fillStyle = '#164e28';
      ctx.fillRect(0, 0, 400, 300);
      // Terrain contours
      ctx.fillStyle = '#0f3d1e';
      ctx.beginPath();
      ctx.ellipse(150, 150, 120, 60, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    this.currentImageBase64 = canvas.toDataURL('image/jpeg');
    this.previewImage(this.currentImageBase64);
    this.runInference();
  },

  previewImage(dataUrl) {
    const imgEl = document.getElementById('wildfire-preview-img');
    if (imgEl) imgEl.src = dataUrl;

    const overlay = document.getElementById('wildfire-hotspot-overlay');
    if (overlay) overlay.innerHTML = '';
  },

  setupSliders() {
    ['wf-temp', 'wf-humidity', 'wf-wind', 'wf-smoke'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => {
          const valEl = document.getElementById(`${id}-val`);
          if (valEl) {
            let unit = '';
            if (id === 'wf-temp') unit = ' °C';
            if (id === 'wf-humidity') unit = ' %';
            if (id === 'wf-wind') unit = ' km/h';
            if (id === 'wf-smoke') unit = ' ppm';
            valEl.textContent = el.value + unit;
          }
          this.runInference();
        });
      }
    });
  },

  async runInference() {
    if (!this.currentImageBase64) return;

    const temp = parseFloat(document.getElementById('wf-temp')?.value || 38);
    const humidity = parseFloat(document.getElementById('wf-humidity')?.value || 20);
    const wind = parseFloat(document.getElementById('wf-wind')?.value || 28);
    const smoke = parseFloat(document.getElementById('wf-smoke')?.value || 350);

    try {
      const res = await fetch('/api/wildfire/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image_base64: this.currentImageBase64,
          ambient_temp_c: temp,
          relative_humidity: humidity,
          wind_speed_kmh: wind,
          smoke_density_ppm: smoke
        })
      });

      const data = await res.json();
      if (data.status === 'success') {
        this.currentAnalysis = data;
        this.renderResults(data);
      }
    } catch (err) {
      console.error("Wildfire CV error:", err);
    }
  },

  renderResults(data) {
    const cv = data.cv_analysis;
    const risk = data.risk_assessment;

    // AI Confidence & Status
    const probEl = document.getElementById('wf-ai-prob');
    if (probEl) probEl.textContent = `${cv.fire_percentage}%`;

    const statusEl = document.getElementById('wf-ai-status');
    if (statusEl) {
      statusEl.textContent = cv.status.replace(/_/g, ' ');
      statusEl.className = `status-chip ${cv.fire_probability > 0.6 ? 'hazard-earthquake' : 'hazard-flood'}`;
    }

    const latencyEl = document.getElementById('wf-ai-latency');
    if (latencyEl) latencyEl.textContent = `${cv.inference_time_ms} ms`;

    const assessmentEl = document.getElementById('wf-ai-assessment');
    if (assessmentEl) assessmentEl.textContent = cv.assessment;

    // Fused Score
    const fusedEl = document.getElementById('wf-fused-score');
    if (fusedEl) {
      fusedEl.textContent = `${risk.risk_score} / 100 (${risk.severity})`;
      fusedEl.style.color = risk.severity === 'CRITICAL' ? '#ef4444' : (risk.severity === 'HIGH' ? '#f97316' : '#10b981');
    }

    // Render Bounding Boxes
    const overlay = document.getElementById('wildfire-hotspot-overlay');
    if (overlay && cv.thermal_hotspots && cv.thermal_hotspots.length > 0) {
      overlay.innerHTML = cv.thermal_hotspots.map(h => {
        const [minX, minY, maxX, maxY] = h.box;
        return `
          <div class="hotspot-bounding-box" style="left: ${minX}%; top: ${minY}%; width: ${maxX - minX}%; height: ${maxY - minY}%;">
            <span style="position: absolute; top: -18px; left: 0; background: #ef4444; color: #fff; font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; padding: 1px 4px; border-radius: 2px;">ACTIVE FLAME ${Math.round(h.confidence * 100)}%</span>
          </div>
        `;
      }).join('');
    }
  },

  async escalateToCommand() {
    if (!this.currentAnalysis) return;
    const risk = this.currentAnalysis.risk_assessment;
    const cv = this.currentAnalysis.cv_analysis;

    try {
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hazard_type: 'wildfire',
          title: `Satellite AI Wildfire Detection: ${cv.status}`,
          description: `${cv.assessment} Detected with ${cv.fire_percentage}% neural confidence. Ambient Temp: ${document.getElementById('wf-temp')?.value}°C, Winds: ${document.getElementById('wf-wind')?.value}km/h.`,
          latitude: 25.3850,
          longitude: 81.8610,
          source: 'ResNet18_Wildfire_Vision_Studio',
          features: this.currentAnalysis.fused_environmental_features
        })
      });
      const data = await res.json();
      if (data.status === 'success') {
        window.showToast("WILDFIRE EVENT ESCALATED TO GIS COMMAND & ALERTS DISPATCHED", "danger");
        // Switch to GIS View
        window.switchView('gis');
        if (window.TelemetryStream) window.TelemetryStream.fetchEvents();
      }
    } catch (err) {
      console.error("Escalation failed:", err);
    }
  }
};

window.WildfireStudio = WildfireStudio;
