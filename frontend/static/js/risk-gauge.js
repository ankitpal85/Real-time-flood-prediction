/**
 * Risk Assessment SVG Circular Gauge & Breakdown Controller
 */

const RiskGauge = {
  currentScore: 0,
  targetScore: 0,
  animationFrame: null,

  init() {
    this.renderGaugeArc(0);
  },

  updateRisk(event) {
    if (!event) return;

    const score = parseFloat(event.risk_score || 0);
    const severity = event.severity || 'LOW';
    const hazard = event.hazard_type || 'flood';

    // Animate Gauge Number
    this.animateGauge(score, severity);

    // Update Severity Badge
    const pill = document.getElementById('gauge-severity-pill');
    if (pill) {
      pill.className = `severity-pill pill-${severity}`;
      pill.textContent = `${severity} RISK LEVEL`;
    }

    // Update Actionable Advisory
    const advisoryEl = document.getElementById('advisory-text');
    if (advisoryEl) {
      advisoryEl.textContent = this.getAdvisory(hazard, severity);
    }

    // Update Affected Radius / Population
    const popEl = document.getElementById('affected-population-val');
    if (popEl) {
      const popEst = Math.round(parseFloat(event.affected_radius || 5) * 18.5);
      popEl.textContent = `~${popEst}k Residents`;
    }

    // Render Dynamic Breakdown Bars
    this.renderBreakdownBars(event);
  },

  animateGauge(target, severity) {
    const numberEl = document.getElementById('gauge-number');
    const start = this.currentScore;
    const duration = 800; // ms
    const startTime = performance.now();

    let strokeColor = '#10b981';
    if (severity === 'CRITICAL') strokeColor = '#ef4444';
    else if (severity === 'HIGH') strokeColor = '#f97316';
    else if (severity === 'MODERATE') strokeColor = '#f59e0b';

    const animate = (currentTime) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3); // ease-out cubic

      const value = start + (target - start) * ease;
      if (numberEl) {
        numberEl.textContent = Math.round(value);
        numberEl.style.color = strokeColor;
      }
      this.renderGaugeArc(value, strokeColor);

      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        this.currentScore = target;
      }
    };

    requestAnimationFrame(animate);
  },

  renderGaugeArc(score, color = '#10b981') {
    const circle = document.getElementById('gauge-progress-circle');
    if (!circle) return;

    // Radius is 70, Circumference = 2 * PI * 70 = 439.8
    const maxOffset = 439.8;
    const pct = Math.min(Math.max(score / 100, 0), 1);
    const offset = maxOffset - (pct * maxOffset * 0.75); // 270 degree arc

    circle.style.strokeDasharray = `${maxOffset}`;
    circle.style.strokeDashoffset = `${offset}`;
    circle.style.stroke = color;
  },

  renderBreakdownBars(event) {
    const container = document.getElementById('breakdown-bars-container');
    if (!container) return;

    let bars = [];
    const extra = event.extra_data || {};

    if (event.hazard_type === 'flood') {
      const rain = extra.rainfall_1h || 45;
      const water = extra.water_level || 84;
      const rate = extra.water_level_rate || 0.15;
      const soil = extra.soil_moisture || 80;

      bars = [
        { label: 'Rainfall Precipitation Rate', val: `${rain} mm/h`, pct: Math.min(100, (rain / 80) * 100), color: '#3b82f6' },
        { label: 'River Water Level vs Danger Mark', val: `${water}m / 84.7m`, pct: Math.min(100, (water / 86) * 100), color: '#ef4444' },
        { label: 'Water Level Rise Velocity', val: `+${rate} m/hr`, pct: Math.min(100, (rate / 0.3) * 100), color: '#f59e0b' },
        { label: 'Catchment Soil Saturation', val: `${soil}%`, pct: soil, color: '#10b981' }
      ];
    } else if (event.hazard_type === 'earthquake') {
      const mag = extra.magnitude || 5.4;
      const depth = extra.depth_km || 14;
      const pga = extra.pga_g || 0.12;

      bars = [
        { label: 'Richter Seismic Magnitude', val: `M ${mag}`, pct: Math.min(100, (mag / 8) * 100), color: '#ef4444' },
        { label: 'Focal Depth Proximity (Shallow)', val: `${depth} km`, pct: Math.min(100, (50 / depth) * 50), color: '#f97316' },
        { label: 'Peak Ground Acceleration (PGA)', val: `${pga} g`, pct: Math.min(100, (pga / 0.3) * 100), color: '#a855f7' }
      ];
    } else if (event.hazard_type === 'wildfire') {
      const prob = extra.fire_probability ? Math.round(extra.fire_probability * 100) : 85;
      const temp = extra.ambient_temp_c || 38;
      const humidity = extra.relative_humidity || 22;
      const wind = extra.wind_speed_kmh || 28;

      bars = [
        { label: 'ResNet18 Satellite Fire AI', val: `${prob}% Match`, pct: prob, color: '#ef4444' },
        { label: 'Ambient Thermal Temperature', val: `${temp} °C`, pct: Math.min(100, (temp / 45) * 100), color: '#f97316' },
        { label: 'Vegetation Aridity (Low Humidity)', val: `${humidity}% RH`, pct: 100 - humidity, color: '#f59e0b' },
        { label: 'Wind Dispersion Velocity', val: `${wind} km/h`, pct: Math.min(100, (wind / 50) * 100), color: '#3b82f6' }
      ];
    } else {
      const slope = extra.slope_angle_deg || 34;
      const rain = extra.rainfall_24h || 180;
      const sat = extra.soil_saturation_pct || 96;

      bars = [
        { label: 'Slope Inclinometer Angle', val: `${slope}°`, pct: Math.min(100, (slope / 45) * 100), color: '#f59e0b' },
        { label: '24-Hour Cumulative Rain', val: `${rain} mm`, pct: Math.min(100, (rain / 200) * 100), color: '#3b82f6' },
        { label: 'Hillside Liquefaction Saturation', val: `${sat}%`, pct: sat, color: '#ef4444' }
      ];
    }

    container.innerHTML = bars.map(b => `
      <div class="bar-row">
        <div class="bar-labels">
          <span class="metric-name">${b.label}</span>
          <span class="metric-val" style="color: ${b.color};">${b.val}</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width: ${b.pct}%; background: ${b.color};"></div>
        </div>
      </div>
    `).join('');
  },

  getAdvisory(hazard, severity) {
    const map = {
      'flood': {
        'CRITICAL': 'MANDATORY EVACUATION: Sangam lowlands at danger mark. Move to High-Ground Shelters.',
        'HIGH': 'FLOOD WARNING: Prepare emergency bags. Evacuate basements and underpasses.',
        'MODERATE': 'FLOOD WATCH: Monitor river telemetry. Stay clear of floodplains.'
      },
      'earthquake': {
        'CRITICAL': 'SEISMIC EMERGENCY: Drop, Cover, and Hold On! Evacuate unsafe high-rises.',
        'HIGH': 'EARTHQUAKE ALERT: Extinguish open fires. Check gas and structural lines.',
        'MODERATE': 'TREMOR ADVISORY: Minor shaking recorded. Stay alert for aftershocks.'
      },
      'wildfire': {
        'CRITICAL': 'WILDFIRE EVACUATION: Immediate escape corridor open North. Close all air vents.',
        'HIGH': 'WILDFIRE THREAT: Create water barriers. Follow air quality warnings.',
        'MODERATE': 'FIRE WEATHER WATCH: High ambient heat & wind. Open burning prohibited.'
      },
      'landslide': {
        'CRITICAL': 'LANDSLIDE IMMINENT: Hillside road closure in effect. Evacuate cut-sections.',
        'HIGH': 'SLOPE INSTABILITY: Avoid mountainous highway cuts.',
        'MODERATE': 'SLOPE WATCH: Heavy saturation observed.'
      }
    };
    return map[hazard]?.[severity] || 'Follow standard civil defense protocols.';
  }
};

window.RiskGauge = RiskGauge;
