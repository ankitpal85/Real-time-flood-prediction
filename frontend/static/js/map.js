/**
 * GIS Tactical Map Controller (Leaflet + OpenStreetMap)
 * Obsidian Command GIS Visualization Layer
 * Enhanced with River Hydrological Gauges, Flood Inundation Polygons & Evacuation Corridors
 * 3D-Style Extrusion, Animated Radar Sweep & Live Pulsing Effects
 */

const TacticalMap = {
  map: null,
  eventMarkers: {},
  evacuationCircles: {},
  facilityMarkers: [],
  riverStationMarkers: [],
  floodInundationLayers: [],
  evacuationRouteLayers: [],
  radarOverlay: null,
  radarAnimation: null,
  rippleLayers: {},
  activeHazardFilter: 'all',
  is3DView: false,
  _lastEventsSig: null,

  init() {
    if (this.map) return;
    // Default centered on Prayagraj / Indo-Gangetic Basin
    this.map = L.map('tactical-map', {
      center: [25.4358, 81.8650],
      zoom: 12,
      zoomControl: true,
      attributionControl: false,
      preferCanvas: true,
      zoomAnimation: true,
      markerZoomAnimation: true,
    });

    // High-Contrast Tactical Dark Canvas Tiles (ESRI / 100% Free, Zero API Key)
    this.baseDark = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: 'Esri, HERE, DeLorme, MapmyIndia'
    }).addTo(this.map);

    // Satellite / Globe layer (Earth from space feel)
    this.baseSatellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: 'Esri, Maxar, GeoEye, Earthstar Geographics'
    });

    // Subtle Tactical Reference & Boundary Layer
    this.refLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      opacity: 0.6
    }).addTo(this.map);

    this.initRadarSweep();

    this.loadEmergencyFacilities();
    this.loadRiverStations();

    // Smooth map move events
    this.map.on('moveend', () => {
      this.updateRipplePositions();
    });
  },

  /* =========================================================================
     RADAR SWEEP (Animated rotating radar effect over map)
     ========================================================================= */
  initRadarSweep() {
    // Create radar canvas overlay
    const radarPane = this.map.createPane('radar-pane');
    radarPane.style.zIndex = 650;
    radarPane.style.pointerEvents = 'none';

    const radarDiv = document.createElement('div');
    radarDiv.style.position = 'absolute';
    radarDiv.style.top = '0';
    radarDiv.style.left = '0';
    radarDiv.style.width = '100%';
    radarDiv.style.height = '100%';
    radarDiv.style.overflow = 'hidden';
    radarDiv.style.zIndex = '650';

    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.width = '100vw';
    canvas.style.height = '100vh';
    canvas.style.mixBlendMode = 'screen';
    canvas.style.opacity = '0.35';
    radarDiv.appendChild(canvas);
    radarPane.appendChild(radarDiv);

    const ctx = canvas.getContext('2d');
    let angle = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let cx = width / 2;
    let cy = height / 2;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      cx = width / 2;
      cy = height / 2;
    };
    resize();
    window.addEventListener('resize', resize);

    let lastDraw = 0;
    const draw = (now = 0) => {
      this.radarAnimation = requestAnimationFrame(draw);
      const gisEl = document.getElementById('view-gis');
      if (document.hidden || !gisEl || !gisEl.classList.contains('active')) {
        return;
      }
      if (now - lastDraw < 50) return; // Cap at ~20fps for smooth low-CPU sweep
      lastDraw = now;

      ctx.clearRect(0, 0, width, height);

      // Outer glow ring
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(width, height) * 0.45, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Sweep line
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      const gradient = ctx.createLinearGradient(0, 0, Math.min(width, height) * 0.5, 0);
      gradient.addColorStop(0, 'rgba(16, 185, 129, 0.85)');
      gradient.addColorStop(0.7, 'rgba(16, 185, 129, 0.25)');
      gradient.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.min(width, height) * 0.5, 0);
      ctx.stroke();
      ctx.restore();

      // Pulse dots along sweep (no expensive canvas shadowBlur)
      ctx.fillStyle = '#10b981';
      for (let i = 0; i < 5; i++) {
        const dist = ((angle + i * 0.5) % (Math.PI * 2));
        const x = cx + Math.cos(dist) * Math.min(width, height) * 0.25;
        const y = cy + Math.sin(dist) * Math.min(width, height) * 0.25;
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      angle += 0.06;
      if (angle > Math.PI * 2) angle = 0;
    };

    this.radarAnimation = requestAnimationFrame(draw);
  },

  stopRadarSweep() {
    if (this.radarAnimation) {
      cancelAnimationFrame(this.radarAnimation);
      this.radarAnimation = null;
    }
  },

  /* =========================================================================
     RIVER STATIONS with 3D-Style Pulsing Markers
     ========================================================================= */
  async loadRiverStations() {
    try {
      const res = await fetch('/api/flood/stations');
      const data = await res.json();
      if (!data.stations) return;

      data.stations.forEach(stn => {
        const isBreached = stn.current_level_m >= stn.danger_level_m;
        const isWarning = stn.current_level_m >= stn.warning_level_m;
        const statusColor = isBreached ? '#ef4444' : (isWarning ? '#f59e0b' : '#3b82f6');

        // 3D-Style Station Icon (stacked layers for depth)
        const stnIcon = L.divIcon({
          className: 'river-station-icon',
          html: `
            <div style="position: relative; width: 70px; height: 70px;">
              <!-- Shadow base -->
              <div style="position: absolute; top: 12px; left: 12px; width: 46px; height: 46px; background: rgba(0,0,0,0.5); border-radius: 50%; filter: blur(4px);"></div>
              <!-- Main card -->
              <div style="position: absolute; top: 0; left: 0; width: 46px; height: 46px; background: rgba(14, 20, 30, 0.95); border: 1.5px solid ${statusColor}; border-radius: 50%; box-shadow: 0 0 15px ${statusColor}66, 0 4px 8px rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; ${isBreached ? 'animation: pulse-danger 1.2s infinite;' : ''} white-space: nowrap;">
                <span style="font-size: 14px;">🌊</span>
              </div>
              <!-- Level badge -->
              <div style="position: absolute; bottom: -14px; left: -4px; background: ${statusColor}; color: #fff; padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: 800; font-family: 'JetBrains Mono', monospace; box-shadow: 0 0 10px ${statusColor};">
                ${stn.current_level_m.toFixed(2)}m
              </div>
            </div>
          `,
          iconSize: [70, 70],
          iconAnchor: [35, 35]
        });

        const marker = L.marker([stn.latitude, stn.longitude], { icon: stnIcon, pane: 'marker-pane' }).addTo(this.map);

        const popupHtml = `
          <div style="min-width: 260px; font-family: 'Inter', sans-serif;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 800; color: ${statusColor}; text-transform: uppercase;">
                ${stn.river} // SENSOR NODE
              </span>
              <span style="font-family: 'JetBrains Mono', monospace; font-size: 9px; color: #94a3b8;">${stn.id}</span>
            </div>
            <h4 style="font-size: 14px; font-weight: 700; color: #fff; margin-bottom: 8px;">${stn.name}</h4>

            <div style="background: rgba(0,0,0,0.4); border-radius: 8px; padding: 12px; margin-bottom: 10px; border: 1px solid rgba(255,255,255,0.06);">
              <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                <span style="color: #94a3b8; font-size: 11px;">Current River Level:</span>
                <strong style="color: ${statusColor}; font-family: 'JetBrains Mono', monospace; font-size: 13px;">${stn.current_level_m} m</strong>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                <span style="color: #94a3b8; font-size: 11px;">Danger Mark:</span>
                <span style="color: #ef4444; font-family: 'JetBrains Mono', monospace; font-size: 13px;">${stn.danger_level_m} m</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                <span style="color: #94a3b8; font-size: 11px;">Surge Velocity:</span>
                <span style="color: #38bdf8; font-family: 'JetBrains Mono', monospace; font-size: 13px;">+${stn.velocity_m_hr} m/hr</span>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8; font-size: 11px;">Flow Discharge:</span>
                <span style="color: #cbd5e1; font-family: 'JetBrains Mono', monospace; font-size: 13px;">${Number(stn.flow_discharge_cusecs).toLocaleString()} cfs</span>
              </div>
            </div>

            <div style="display: flex; gap: 8px;">
              <button onclick="window.switchView('flood'); if (window.FloodStudio) window.FloodStudio.applyScenario('sangam_cloudburst_surge');" 
                      style="flex: 1; background: #3b82f6; color: #fff; border: none; font-size: 11px; font-weight: 700; padding: 8px; border-radius: 6px; cursor: pointer; text-transform: uppercase; letter-spacing: 0.5px;">
                OPEN IN FLOOD AI PREDICTOR
              </button>
            </div>
          </div>
        `;

        marker.bindPopup(popupHtml, { className: 'custom-leaflet-popup', direction: 'top', offset: [0, -10] });
        this.riverStationMarkers.push(marker);
      });
    } catch (err) {
      console.warn("Could not load river stations:", err);
    }
  },

  /* =========================================================================
     EVENTS with 3D-Style Extruded Circles & Animated Ripples
     ========================================================================= */
  updateEvents(events) {
    if (!this.map) return;

    const sig = events.map(e => `${e.id}:${e.severity}:${e.risk_score}:${e.latitude}:${e.longitude}`).join('|') + '@' + this.activeHazardFilter;
    if (sig === this._lastEventsSig) return;
    this._lastEventsSig = sig;

    requestAnimationFrame(() => {
      // Clear previous markers
      Object.values(this.eventMarkers).forEach(m => this.map.removeLayer(m));
      Object.values(this.evacuationCircles).forEach(c => this.map.removeLayer(c));
      Object.values(this.rippleLayers).forEach(r => this.map.removeLayer(r));
      this.eventMarkers = {};
      this.evacuationCircles = {};
      this.rippleLayers = {};

      events.forEach(evt => {
        if (this.activeHazardFilter !== 'all' && evt.hazard_type !== this.activeHazardFilter) {
          return;
        }

        const lat = parseFloat(evt.latitude);
        const lon = parseFloat(evt.longitude);
        if (isNaN(lat) || isNaN(lon)) return;

        const severity = evt.severity || 'LOW';
        const hazard = evt.hazard_type;
        const radiusKm = parseFloat(evt.affected_radius || 5.0);

        let color = '#10b981';
        if (severity === 'CRITICAL') color = '#ef4444';
        else if (severity === 'HIGH') color = '#f97316';
        else if (severity === 'MODERATE') color = '#f59e0b';

        // 3D-Style Extruded Circle (stacked for depth effect)
        const extrusion = L.circle([lat, lon], {
          radius: (isNaN(radiusKm) ? 5.0 : radiusKm) * 1000,
          color: color,
          fillColor: color,
          fillOpacity: 0.18,
          weight: 2,
          dashArray: severity === 'CRITICAL' ? '6, 6' : null
        }).addTo(this.map);
        this.evacuationCircles[evt.id] = extrusion;

        // Inner core (3D effect)
        const core = L.circle([lat, lon], {
          radius: (isNaN(radiusKm) ? 5.0 : radiusKm) * 0.35 * 1000,
          color: color,
          fillColor: color,
          fillOpacity: 0.45,
          weight: 2
        }).addTo(this.map);
        this.evacuationCircles[evt.id + '-core'] = core;

        // Animated ripple for CRITICAL events
        if (severity === 'CRITICAL') {
          this.addRippleRing(lat, lon, radiusKm, color, evt.id);
        }

        // Pulse Epicenter Marker
        const hazardIcon = hazard === 'flood' ? '🌊' : (hazard === 'wildfire' ? '🔥' : (hazard === 'earthquake' ? '⚡' : '⛰️'));

        const customIcon = L.divIcon({
          className: 'custom-map-icon',
          html: `
            <div class="map-epicenter-marker" style="color: ${color}; position: relative; width: 40px; height: 40px;">
              <div style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: rgba(14, 17, 23, 0.9); border: 2.5px solid ${color}; border-radius: 50%; box-shadow: 0 0 18px ${color}; display: flex; align-items: center; justify-content: center; font-size: 16px; z-index: 2;">
                ${hazardIcon}
              </div>
              <div style="position: absolute; top: -4px; left: -4px; width: 100%; height: 100%; border: 2px solid ${color}; border-radius: 50%; animation: radar-ping 2s cubic-bezier(0, 0, 0.2, 1) infinite; z-index: 1;"></div>
            </div>
          `,
          iconSize: [40, 40],
          iconAnchor: [20, 20]
        });

        const marker = L.marker([lat, lon], { icon: customIcon }).addTo(this.map);

        const popupHtml = `
          <div style="min-width: 280px; font-family: 'Inter', sans-serif;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700; color: ${color}; text-transform: uppercase;">${hazard} // ${severity}</span>
              <span style="font-family: 'JetBrains Mono', monospace; font-size: 12px; font-weight: 800; color: #fff;">SCORE: ${evt.risk_score}</span>
            </div>
            <h4 style="font-size: 14px; font-weight: 700; color: #fff; margin-bottom: 8px;">${evt.title}</h4>
            <p style="font-size: 11px; color: #94a3b8; line-height: 1.4; margin-bottom: 10px;">${evt.description || ''}</p>

            <div style="background: rgba(0,0,0,0.3); border-radius: 6px; padding: 10px; margin-bottom: 10px; border: 1px solid rgba(255,255,255,0.06); font-size: 11px;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #94a3b8;">Severity:</span>
                <span style="color: ${color}; font-weight: 700;">${severity}</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #94a3b8;">Radius:</span>
                <span style="color: #38bdf8; font-family: 'JetBrains Mono', monospace;">${radiusKm.toFixed(1)} km</span>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">Source:</span>
                <span style="color: #cbd5e1; font-family: 'JetBrains Mono', monospace;">${evt.source || 'Live'}</span>
              </div>
            </div>

            <div style="display: flex; gap: 6px;">
              <button onclick="window.selectDisasterEvent('${evt.id}')" style="flex: 1; background: #10b981; color: #000; border: none; font-size: 11px; font-weight: 700; padding: 7px 10px; border-radius: 4px; cursor: pointer; text-transform: uppercase;">INSPECT</button>
              <button onclick="TacticalMap.flyToCoordinates(${lat}, ${lon})" style="background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); font-size: 11px; padding: 7px 10px; border-radius: 4px; cursor: pointer;">ZOOM</button>
            </div>
          </div>
        `;

        marker.bindPopup(popupHtml, { className: 'custom-leaflet-popup' });
        marker.on('click', () => {
          if (window.selectDisasterEvent) {
            window.selectDisasterEvent(evt.id);
          }
        });

        this.eventMarkers[evt.id] = marker;
      });
    });
  },

  addRippleRing(lat, lon, radiusKm, color, eventId) {
    const ripple = L.circle([lat, lon], {
      radius: (isNaN(radiusKm) ? 5.0 : radiusKm) * 1000 * 1.25,
      color: color,
      fillColor: 'transparent',
      fillOpacity: 0,
      weight: 1.5,
      opacity: 0.45,
      dashArray: '8, 8'
    }).addTo(this.map);
    this.rippleLayers[eventId] = ripple;
  },

  updateRipplePositions() {
    // Ripples are attached to map, they move automatically
  },

  /* =========================================================================
     FLOOD EVENT with 3D Inundation Polygon + Evacuation Routes
     ========================================================================= */
  displayFloodEvent(event) {
    if (!this.map || !event) return;

    const lat = parseFloat(event.latitude);
    const lon = parseFloat(event.longitude);
    if (isNaN(lat) || isNaN(lon)) return;

    // Smooth tactical fly-to
    this.map.flyTo([lat, lon], 13, { duration: 1.5, easeLinearity: 0.2 });

    // Clear old flood layers
    this.clearFloodLayers();

    const extra = event.extra_data || {};
    const radiusKm = parseFloat(event.affected_radius || 5.0);

    // 1. Render Predicted Inundation GeoJSON Polygon (3D-style extruded look)
    if (extra.inundation_geojson && extra.inundation_geojson.geometry) {
      const severity = extra.inundation_geojson.properties?.severity || 'LOW';
      const fillColor = severity === 'CRITICAL' ? '#ef4444' : (severity === 'HIGH' ? '#f97316' : '#3b82f6');

      const geoLayer = L.geoJSON(extra.inundation_geojson, {
        style: {
          color: '#38bdf8',
          weight: 3,
          opacity: 0.9,
          fillColor: fillColor,
          fillOpacity: 0.4,
          dashArray: '5, 5'
        }
      }).addTo(this.map);
      this.floodInundationLayers.push(geoLayer);

      // Inner dark core for 3D depth
      const core = L.circle([lat, lon], {
        radius: (radiusKm * 0.3) * 1000,
        color: '#ef4444',
        fillColor: '#ef4444',
        fillOpacity: 0.5,
        weight: 3
      }).addTo(this.map);
      this.floodInundationLayers.push(core);

      // Outer pulsing perimeter
      const perimeter = L.circle([lat, lon], {
        radius: radiusKm * 1000,
        color: '#06b6d4',
        fillColor: '#0284c7',
        fillOpacity: 0.15,
        weight: 3,
        dashArray: '8, 8'
      }).addTo(this.map);
      perimeter.bindTooltip(`FORECASTED FLOOD PERIMETER (${radiusKm.toFixed(1)}km)`, { permanent: false, direction: 'bottom' });
      this.floodInundationLayers.push(perimeter);
    }

    // 2. Render Core Submerged Center Circle
    const innerSubmerged = L.circle([lat, lon], {
      radius: (radiusKm * 0.45) * 1000,
      color: '#ef4444',
      fillColor: '#ef4444',
      fillOpacity: 0.4,
      weight: 2
    }).addTo(this.map);
    innerSubmerged.bindTooltip("DEEP INUNDATION ZONE — ACTIVE WATERLOGGING", { permanent: false, direction: 'top' });
    this.floodInundationLayers.push(innerSubmerged);

    // 3. Render Projected Inundation Expansion Perimeter
    const outerPerimeter = L.circle([lat, lon], {
      radius: radiusKm * 1000,
      color: '#06b6d4',
      fillColor: '#0284c7',
      fillOpacity: 0.15,
      weight: 2,
      dashArray: '6, 6'
    }).addTo(this.map);
    outerPerimeter.bindTooltip(`FORECASTED FLOOD PERIMETER (${radiusKm.toFixed(1)}km)`, { permanent: false, direction: 'bottom' });
    this.floodInundationLayers.push(outerPerimeter);

    // 4. Render Safe Evacuation Corridors to nearby Relief Shelters
    this.drawEvacuationRoutes(lat, lon);
  },

  drawEvacuationRoutes(floodLat, floodLon) {
    // Clear old routes
    this.evacuationRouteLayers.forEach(l => this.map.removeLayer(l));
    this.evacuationRouteLayers = [];

    // Target High-Ground Shelters
    const targets = [
      { lat: 25.4550, lon: 81.8650, name: "Sector 4 High-Ground Community Shelter" },
      { lat: 25.4380, lon: 81.8490, name: "SRN Apex Trauma Medical Center" },
      { lat: 25.3980, lon: 81.8720, name: "Naini Relief Camp Beta" }
    ];

    targets.forEach((t, i) => {
      // Draw dashed green evacuation corridor line (no rAF loop leak)
      const routeLine = L.polyline([[floodLat, floodLon], [t.lat, t.lon]], {
        color: '#10b981',
        weight: 3,
        opacity: 0.85,
        dashArray: '10, 8'
      }).addTo(this.map);

      routeLine.bindTooltip(`SAFE EVACUATION CORRIDOR → ${t.name}`, { sticky: true, direction: 'top' });
      this.evacuationRouteLayers.push(routeLine);

      // Target marker
      const tIcon = L.divIcon({
        className: 'shelter-icon',
        html: `
          <div style="width: 24px; height: 24px; border-radius: 50%; background: rgba(16, 185, 129, 0.9); border: 2px solid #10b981; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; color: #000; box-shadow: 0 0 12px #10b981;">S</div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      const tm = L.marker([t.lat, t.lon], { icon: tIcon }).addTo(this.map);
      tm.bindPopup(`<strong>${t.name}</strong><br>Safe Evacuation Shelter`, { className: 'custom-leaflet-popup' });
      this.evacuationRouteLayers.push(tm);
    });
  },

  clearFloodLayers() {
    this.floodInundationLayers.forEach(l => this.map.removeLayer(l));
    this.floodInundationLayers = [];
    this.evacuationRouteLayers.forEach(l => this.map.removeLayer(l));
    this.evacuationRouteLayers = [];
  },

  /* =========================================================================
     EMERGENCY FACILITIES
     ========================================================================= */
  loadEmergencyFacilities() {
    const facilities = [
      { name: "SRN Apex Trauma Medical Center", type: "hospital", lat: 25.4380, lon: 81.8490 },
      { name: "Tej Bahadur Sapru District Hospital", type: "hospital", lat: 25.4520, lon: 81.8380 },
      { name: "Sector 4 High-Ground Shelter Alpha", type: "shelter", lat: 25.4550, lon: 81.8650 },
      { name: "Naini Relief Camp Beta", type: "shelter", lat: 25.3980, lon: 81.8720 },
      { name: "NDRF 11th Water Rescue Base", type: "rescue", lat: 25.4310, lon: 81.8750 }
    ];

    facilities.forEach(fac => {
      let iconColor = '#3b82f6';
      let symbol = 'H';
      if (fac.type === 'shelter') { iconColor = '#10b981'; symbol = 'S'; }
      else if (fac.type === 'rescue') { iconColor = '#a855f7'; symbol = 'R'; }

      const facIcon = L.divIcon({
        className: 'facility-marker',
        html: `
          <div style="position: relative; width: 26px; height: 26px;">
            <div style="position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; background: rgba(14, 17, 23, 0.9); border: 1.5px solid ${iconColor}; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 800; color: ${iconColor}; box-shadow: 0 0 10px rgba(0,0,0,0.8); z-index: 2;">
              ${symbol}
            </div>
            <div style="position: absolute; top: -3px; left: -3px; width: 26px; height: 26px; border: 1px solid ${iconColor}; border-radius: 50%; box-shadow: 0 0 8px ${iconColor};"></div>
          </div>
        `,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });

      const m = L.marker([fac.lat, fac.lon], { icon: facIcon }).addTo(this.map);
      m.bindPopup(`
        <div style="font-family: 'Inter', sans-serif; font-size: 12px; color: #fff; min-width: 200px;">
          <strong style="color: ${iconColor}; text-transform: uppercase;">[${fac.type}]</strong><br/>
          ${fac.name}<br/>
          <span style="font-size: 10px; color: #94a3b8; font-family: 'JetBrains Mono', monospace;">STATUS: 24/7 OPERATIONAL</span>
        </div>
      `, { className: 'custom-leaflet-popup' });
      this.facilityMarkers.push(m);
    });
  },

  /* =========================================================================
     BASE MAP TOGGLE (Dark Tactical <-> Satellite Globe)
     ========================================================================= */
  toggleBaseMap() {
    const hasSatellite = this.map.hasLayer(this.baseSatellite);
    if (hasSatellite) {
      this.map.removeLayer(this.baseSatellite);
      this.map.addLayer(this.baseDark);
      return 'dark';
    } else {
      this.map.removeLayer(this.baseDark);
      this.map.addLayer(this.baseSatellite);
      return 'satellite';
    }
  },

  flyToCoordinates(lat, lon, zoom = 13) {
    const latitude = parseFloat(lat);
    const longitude = parseFloat(lon);
    if (!isNaN(latitude) && !isNaN(longitude) && this.map) {
      this.map.flyTo([latitude, longitude], zoom, { duration: 1.2, easeLinearity: 0.25 });
    }
  },

  setHazardFilter(filter) {
    this.activeHazardFilter = filter;
    if (window.TelemetryStream) {
      window.TelemetryStream.fetchEvents();
    }
  }
};

window.TacticalMap = TacticalMap;
