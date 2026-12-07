/**
 * GIS Tactical Map Controller (Leaflet + OpenStreetMap)
 * Obsidian Command GIS Visualization Layer
 * Enhanced with River Hydrological Gauges, Flood Inundation Polygons & Evacuation Corridors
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
  activeHazardFilter: 'all',

  init() {
    // Default centered on Prayagraj / Indo-Gangetic Basin
    this.map = L.map('tactical-map', {
      center: [25.4358, 81.8650],
      zoom: 12,
      zoomControl: true,
      attributionControl: false
    });

    // High-Contrast Tactical Dark Canvas Tiles (ESRI / 100% Free, Zero API Key, Zero Watermarks)
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
      attribution: 'Esri, HERE, DeLorme, MapmyIndia'
    }).addTo(this.map);

    // Subtle Tactical Reference & Boundary Layer
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
      opacity: 0.65
    }).addTo(this.map);

    this.loadEmergencyFacilities();
    this.loadRiverStations();
  },

  async loadRiverStations() {
    try {
      const res = await fetch('/api/flood/stations');
      const data = await res.json();
      if (!data.stations) return;

      data.stations.forEach(stn => {
        const isBreached = stn.current_level_m >= stn.danger_level_m;
        const isWarning = stn.current_level_m >= stn.warning_level_m;
        const statusColor = isBreached ? '#ef4444' : (isWarning ? '#f59e0b' : '#3b82f6');
        const pulseAnim = isBreached ? 'animation: pulse-danger 1.5s infinite;' : '';

        const stnIcon = L.divIcon({
          className: 'river-station-icon',
          html: `
            <div style="background: rgba(14, 20, 30, 0.95); border: 1.5px solid ${statusColor}; border-radius: 6px; padding: 2px 6px; display: flex; align-items: center; gap: 5px; box-shadow: 0 0 10px ${statusColor}66; ${pulseAnim} white-space: nowrap;">
              <span style="font-size: 11px;">🌊</span>
              <div style="display: flex; flex-direction: column; line-height: 1.1;">
                <span style="font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 800; color: #fff;">${stn.current_level_m.toFixed(2)}m</span>
                <span style="font-size: 8px; font-family: 'Inter', sans-serif; color: ${statusColor}; font-weight: 700;">${stn.trend}</span>
              </div>
            </div>
          `,
          iconSize: [68, 26],
          iconAnchor: [34, 13]
        });

        const marker = L.marker([stn.latitude, stn.longitude], { icon: stnIcon }).addTo(this.map);
        
        const popupHtml = `
          <div style="min-width: 230px; font-family: 'Inter', sans-serif;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 800; color: ${statusColor}; text-transform: uppercase;">
                ${stn.river} // SENSOR NODE
              </span>
              <span style="font-family: 'JetBrains Mono', monospace; font-size: 9px; color: #94a3b8;">${stn.id}</span>
            </div>
            <h4 style="font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 6px;">${stn.name}</h4>
            
            <div style="background: rgba(0,0,0,0.4); border-radius: 6px; padding: 8px; margin-bottom: 8px; font-size: 11px;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #94a3b8;">Current River Level:</span>
                <strong style="color: ${statusColor}; font-family: 'JetBrains Mono', monospace;">${stn.current_level_m} m</strong>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #94a3b8;">Danger Mark:</span>
                <span style="color: #ef4444; font-family: 'JetBrains Mono', monospace;">${stn.danger_level_m} m</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #94a3b8;">Surge Velocity:</span>
                <span style="color: #38bdf8; font-family: 'JetBrains Mono', monospace;">+${stn.velocity_m_hr} m/hr</span>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">Flow Discharge:</span>
                <span style="color: #cbd5e1; font-family: 'JetBrains Mono', monospace;">${Number(stn.flow_discharge_cusecs).toLocaleString()} cfs</span>
              </div>
            </div>

            <button onclick="window.switchView('flood'); if (window.FloodStudio) window.FloodStudio.applyScenario('sangam_cloudburst_surge');" 
                    style="width: 100%; background: #3b82f6; color: #fff; border: none; font-size: 11px; font-weight: 700; padding: 6px; border-radius: 4px; cursor: pointer;">
              OPEN IN FLOOD AI PREDICTOR
            </button>
          </div>
        `;

        marker.bindPopup(popupHtml, { className: 'custom-leaflet-popup' });
        this.riverStationMarkers.push(marker);
      });
    } catch (err) {
      console.warn("Could not load river stations:", err);
    }
  },

  updateEvents(events) {
    if (!this.map) return;

    // Clear previous markers
    Object.values(this.eventMarkers).forEach(m => this.map.removeLayer(m));
    Object.values(this.evacuationCircles).forEach(c => this.map.removeLayer(c));
    this.eventMarkers = {};
    this.evacuationCircles = {};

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

      // Color mapping
      let color = '#10b981';
      if (severity === 'CRITICAL') color = '#ef4444';
      else if (severity === 'HIGH') color = '#f97316';
      else if (severity === 'MODERATE') color = '#f59e0b';

      if (hazard === 'flood' && severity === 'CRITICAL') {
        color = '#ef4444'; // Critical flood warning
      }

      // Evacuation circle
      const circle = L.circle([lat, lon], {
        radius: (isNaN(radiusKm) ? 5.0 : radiusKm) * 1000,
        color: color,
        fillColor: hazard === 'flood' ? '#3b82f6' : color,
        fillOpacity: severity === 'CRITICAL' ? 0.22 : 0.12,
        weight: 1.5,
        dashArray: severity === 'CRITICAL' ? '4, 4' : null
      }).addTo(this.map);
      this.evacuationCircles[evt.id] = circle;

      // Pulse Epicenter Marker with Hazard Specific Emoji
      const hazardIcon = hazard === 'flood' ? '🌊' : (hazard === 'wildfire' ? '🔥' : (hazard === 'earthquake' ? '⚡' : '⛰️'));
      
      const customIcon = L.divIcon({
        className: 'custom-map-icon',
        html: `
          <div class="map-epicenter-marker" style="color: ${color}; position: relative;">
            <div style="width: 28px; height: 28px; background: rgba(14, 17, 23, 0.9); border: 2px solid ${color}; border-radius: 50%; box-shadow: 0 0 14px ${color}; display: flex; align-items: center; justify-content: center; font-size: 13px;">
              ${hazardIcon}
            </div>
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const marker = L.marker([lat, lon], { icon: customIcon }).addTo(this.map);

      // Interactive Popup
      const popupHtml = `
        <div style="min-width: 230px; font-family: 'Inter', sans-serif;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700; color: ${color}; text-transform: uppercase;">${hazard} // ${severity}</span>
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 800; color: #fff;">SCORE: ${evt.risk_score}</span>
          </div>
          <h4 style="font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 4px;">${evt.title}</h4>
          <p style="font-size: 11px; color: #94a3b8; line-height: 1.4; margin-bottom: 8px;">${evt.description || ''}</p>
          <div style="display: flex; gap: 6px;">
            <button onclick="window.selectDisasterEvent('${evt.id}')" style="flex: 1; background: #10b981; color: #000; border: none; font-size: 11px; font-weight: 700; padding: 5px 8px; border-radius: 4px; cursor: pointer;">INSPECT</button>
            <button onclick="TacticalMap.flyToCoordinates(${lat}, ${lon})" style="background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); font-size: 11px; padding: 5px 8px; border-radius: 4px; cursor: pointer;">ZOOM</button>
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
  },

  displayFloodEvent(event) {
    if (!this.map || !event) return;

    const lat = parseFloat(event.latitude);
    const lon = parseFloat(event.longitude);
    if (isNaN(lat) || isNaN(lon)) return;

    // Smooth tactical fly-to
    this.map.flyTo([lat, lon], 13, { duration: 1.2 });

    // Clear old flood layers
    this.clearFloodLayers();

    const extra = event.extra_data || {};
    const radiusKm = parseFloat(event.affected_radius || 5.0);

    // 1. Render Predicted Inundation GeoJSON Polygon if available
    if (extra.inundation_geojson && extra.inundation_geojson.geometry) {
      const geoLayer = L.geoJSON(extra.inundation_geojson, {
        style: {
          color: '#38bdf8',
          weight: 2,
          opacity: 0.85,
          fillColor: '#0284c7',
          fillOpacity: 0.35,
          dashArray: '3, 4'
        }
      }).addTo(this.map);
      this.floodInundationLayers.push(geoLayer);
    }

    // 2. Render Core Submerged Center Circle
    const innerSubmerged = L.circle([lat, lon], {
      radius: (radiusKm * 0.45) * 1000,
      color: '#ef4444',
      fillColor: '#ef4444',
      fillOpacity: 0.35,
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
    outerPerimeter.bindTooltip(`FORECASTED FLOOD PERIMETER (${radiusKm}km)`, { permanent: false, direction: 'bottom' });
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
      { lat: 25.4380, lon: 81.8490, name: "SRN Apex Trauma Medical Center" }
    ];

    targets.forEach(t => {
      // Draw animated dashed green evacuation line
      const routeLine = L.polyline([[floodLat, floodLon], [t.lat, t.lon]], {
        color: '#10b981',
        weight: 3,
        opacity: 0.85,
        dashArray: '8, 8'
      }).addTo(this.map);
      
      routeLine.bindTooltip(`SAFE EVACUATION CORRIDOR → ${t.name}`, { sticky: true });
      this.evacuationRouteLayers.push(routeLine);
    });
  },

  clearFloodLayers() {
    this.floodInundationLayers.forEach(l => this.map.removeLayer(l));
    this.floodInundationLayers = [];
    this.evacuationRouteLayers.forEach(l => this.map.removeLayer(l));
    this.evacuationRouteLayers = [];
  },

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
          <div style="width: 20px; height: 20px; border-radius: 4px; background: rgba(14, 17, 23, 0.9); border: 1px solid ${iconColor}; display: flex; align-items: center; justify-content: center; font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 800; color: ${iconColor}; box-shadow: 0 0 8px rgba(0,0,0,0.8);">
            ${symbol}
          </div>
        `,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });

      const m = L.marker([fac.lat, fac.lon], { icon: facIcon }).addTo(this.map);
      m.bindPopup(`
        <div style="font-family: 'Inter', sans-serif; font-size: 12px; color: #fff;">
          <strong style="color: ${iconColor}; text-transform: uppercase;">[${fac.type}]</strong><br/>
          ${fac.name}<br/>
          <span style="font-size: 10px; color: #94a3b8; font-family: 'JetBrains Mono', monospace;">STATUS: 24/7 OPERATIONAL</span>
        </div>
      `, { className: 'custom-leaflet-popup' });
      this.facilityMarkers.push(m);
    });
  },

  flyToCoordinates(lat, lon, zoom = 13) {
    const latitude = parseFloat(lat);
    const longitude = parseFloat(lon);
    if (!isNaN(latitude) && !isNaN(longitude) && this.map) {
      this.map.flyTo([latitude, longitude], zoom, { duration: 1.2 });
    }
  },

  setHazardFilter(filter) {
    this.activeHazardFilter = filter;
  }
};

window.TacticalMap = TacticalMap;
