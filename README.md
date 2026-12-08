# 🌊 AEGIS // FLOOD — Real-Time Flood Prediction, GIS Command & Multi-Role Alert System

A full-stack **Real-Time Hydrological Flood Prediction, Inundation GIS & Emergency Response Platform** built with **Python (Flask + Flask-SocketIO)**, **SQLite (WAL Mode)**, **Leaflet.js**, and a **Frosted Glassmorphism UI**.

AegisFlood combines **live climatic weather APIs** across 12 Indian cities with an **SCS Curve Number hydrological physics & AI risk engine**, **role-based portals** (**Commander**, **Citizen**, **Responder**), **WebSocket `<100ms` real-time push alerts**, **Haversine geo-targeted evacuation broadcasts**, **Citizen SOS distress pinning**, and optional **Twilio SMS / WhatsApp + SMTP Email** alerting.

---

## ✨ Visual Tour & Role-Based Interfaces

### 1. Role-Based Glassmorphism Login & Sign Up Portal
Supports secure account registration (`POST /api/auth/signup`), role-enforced login (`POST /api/auth/login`), mobile number capture for SMS/WhatsApp alerts, GPS/City location syncing, and 1-click demo access.

![Role-Based Login and Sign Up Portal](screenshots/01-login-portal.jpg)

---

### 2. Commander — Tactical GIS Basin Command (Dark Canvas & Satellite Globe View)
Real-time river basin telemetry stream, Leaflet GIS inundation zones with pulsing critical markers, 0–100 AI Risk Gauge, emergency directives, **Broadcast Evacuation Advisory**, and **Dispatch Emergency Teams**.

| Tactical Dark GIS View | Satellite Globe View (`GLOBE: ON`) |
| :---: | :---: |
| ![Commander GIS Dark View](screenshots/02-gis-command-dark.jpg) | ![Commander GIS Satellite Globe View](screenshots/03-gis-globe-view.jpg) |

---

### 3. Commander — HydroAI Predictor Studio
Interactive 9-parameter hydrological simulator supporting 12 Indian cities, 4 realistic flood scenario presets, real-time **24-hour Lead-Time Hydrograph** (`T+1h` to `T+24h`), and weighted factor breakdown.

![HydroAI Predictor Studio](screenshots/04-hydroai-studio.jpg)

---

### 4. Citizen — Live Climatic Weather, Safety Guidance & SOS Distress Portal
Displays real-time weather & flood outlook from live climatic APIs (`OpenWeatherMap → WeatherAPI → Visual Crossing`), geo-targeted evacuation advisories from the Commander, safety guidance, nearby relief shelters/hospitals, and a 1-click **🆘 SOS / Need Rescue** distress beacon with live GPS.

![Citizen Safety Live Weather and SOS Portal](screenshots/05-citizen-portal.jpg)

---

### 5. Field Responder — Emergency Operations & Tactical Checklist Portal
Shows active deployments sorted by priority & unit distance (`km`), exact GPS coordinates, stage-wise **"What To Do"** tactical rescue checklists, direct Commander dispatch orders, nearby rescue bases/hospitals, and live field status reporting (`EN ROUTE` / `ON SCENE` / `RESOLVE` + situation log).

![Field Responder Operations Portal](screenshots/06-responder-portal.jpg)

---

### 6. Active Emergency Incidents & Citizen SOS Verification Matrix
Tracks automated hydrological alerts, scenario simulations, field responder updates, and live **Citizen SOS** rescue tickets in real time.

| Incident Detail & Action Timeline | Full Active Emergency Incidents & SOS Matrix |
| :---: | :---: |
| ![Incident Detail Card](screenshots/07-incident-card.jpg) | ![Active Emergency Incidents Matrix](screenshots/08-incidents-matrix.jpg) |

---

## 🧠 How the Hydrological AI & Risk Scoring Engine Works

### 1. Live Climatic Data Ingestion (`backend/services/live_weather.py`)
Fetches real-time rainfall (`1h` & `24h`), temperature, relative humidity, and wind speed using a resilient fallback chain:
`OpenWeatherMap → WeatherAPI.com → Visual Crossing → Simulated Fallback` (with per-coordinate 5-minute caching and on-demand `refresh=1`).

Supported Indian cities (`INDIAN_CITIES`): **Prayagraj**, **Varanasi**, **Patna**, **Kolkata**, **Guwahati**, **Delhi**, **Chennai**, **Mumbai**, **Bengaluru**, **Hyderabad**, **Ahmedabad**, and **Lucknow** — each calibrated with its own river name, `warning_mark`, and `danger_mark`.

### 2. SCS Curve Number Runoff & Hydrodynamic Forecasting (`backend/services/flood_prediction.py`)
1. **SCS Runoff Coefficient:**
   - $\text{saturation\_factor} = \max(0.2,\; \text{soil\_moisture} / 100.0)$
   - $\text{runoff\_coefficient} = 0.35 + 0.55 \times \text{saturation\_factor}$ (range `0.46`–`0.90`)
   - $\text{excess\_runoff\_mm} = \text{rainfall\_1h} \times \text{runoff\_coefficient}$
2. **Effective Surge Velocity (`m/hr`):** Combines gauge rate of rise, catchment runoff acceleration, and upstream barrage discharge excess above `150,000 cusecs`.
3. **Time-to-Danger Breach:** Predicts exact hours remaining until `danger_mark` is crossed (`CURRENTLY_BREACHED`, `PREDICTED_BREACH`, or `SAFE_OR_RECEDING`).
4. **24-Hour Attenuated Hydrograph:** Projects `T+1h`, `T+2h`, `T+3h`, `T+4h`, `T+6h`, `T+12h`, `T+24h` with hydrodynamic decay $\max(0.4,\; 1.0 - 0.025t)$.
5. **100-Point Multi-Factor Risk Score:**
   - **River Water Elevation vs. Danger Mark:** `0 – 35 pts`
   - **Catchment Rainfall Intensity & 24h Forecast:** `0 – 25 pts`
   - **Hydraulic Surge Velocity:** `0 – 20 pts`
   - **Soil Saturation & Upstream Dam Discharge:** `0 – 20 pts`
6. **Severity Classification:**
   - 🔴 **`CRITICAL`** (`risk_score >= 80.0` or `water_level >= danger_mark + 0.5`) → Stage IV Mandatory Evacuation
   - 🟠 **`HIGH`** (`risk_score >= 65.0` or `water_level >= danger_mark`) → Stage III Flood Warning
   - 🟡 **`MODERATE`** (`risk_score >= 45.0` or `water_level >= warning_mark`) → Stage II Flood Watch
   - 🟢 **`LOW`** (`risk_score < 45.0`) → Stage I Routine Surveillance
7. **24-Vertex Elliptical GeoJSON Inundation Contour:** Generates an elongated river-corridor polygon rotated along the local river axis (`35°`) with harmonic terrain ripples.

### 3. Hybrid Multi-Hazard Anti-False-Positive Engine (`backend/services/risk_engine.py`)
Supports **Flood**, **Earthquake**, **Wildfire**, and **Landslide** risk scoring with multi-signal confirmation (`classify_severity`): requires at least 2 independent abnormal signals to escalate a high score (`>= 81.0`) to `CRITICAL`, suppressing single-sensor false alarms.

---

## ⚡ Real-Time Architecture & Alert Channels

```mermaid
flowchart LR
    C[Commander] -->|Broadcast Advisory| H[Haversine Geo-Filter]
    H -->|WebSocket room user_id| Cit[Logged-In Citizens in Radius]
    H -->|Twilio SMS/WhatsApp + SMTP| Off[Registered Users in Radius]
    C -->|Dispatch Emergency Teams| Resp[Logged-In Responders]
    Cit -->|Send SOS + Live GPS| Both[Commander Map + Responder Missions]
```

- **WebSockets (`Flask-SocketIO` + `simple-websocket`):** Room-based (`user_<id>`, `role_admin`, `role_responder`, `role_citizen`) instant push for `new_alert`, `sos_emergency`, `events_updated`, and `incidents_updated` (with 20s background fallback sync).
- **Geo-Targeted Alerts (`backend/services/gis_service.py`):** Uses the Haversine great-circle distance formula ($R = 6371\text{ km}$) to filter users within the affected flood radius.
- **External Phone & Email Dispatch (`backend/services/messaging_service.py`):** Non-blocking background dispatcher for **Twilio SMS**, **Twilio WhatsApp**, and **SMTP Email** when configured in `.env`.

---

## 🛠️ Tech Stack

- **Backend:** Python 3, Flask, Flask-CORS, Flask-SocketIO, Werkzeug Security, SQLite (WAL mode + indexed tables), Requests
- **Hydrology & ML:** NumPy, Pandas, Scikit-Learn, Pillow
- **Frontend:** Vanilla JavaScript (ES6+), HTML5, CSS3 (Frosted Glassmorphism), Leaflet.js, Socket.IO Client, Web Audio API (Tactical Siren), Browser Notification API

---

## 🚀 Quick Start (Run Locally)

### 1. Clone the Repository
```bash
git clone https://github.com/ankitpal85/Real-time-flood-prediction.git
cd Real-time-flood-prediction
```

### 2. Install Dependencies
```bash
pip install -r requirements.txt
```

### 3. Configure Environment Variables (Optional for Live APIs & SMS/Email)
Create a `.env` file in the project root:
```env
# Weather APIs (optional — falls back cleanly if omitted)
open_weather_api=your_openweathermap_key
weather_api_key=your_weatherapi_key
Visual_crossing_api_key=your_visualcrossing_key

# Optional Twilio SMS / WhatsApp & SMTP Email Alerts
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_SMS_FROM=
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=
```

### 4. Start the Application
```bash
python run.py
```
*(Or double-click `run.bat` on Windows.)*

Open **http://127.0.0.1:5000** in your browser.

### Demo Credentials (Password: `password123`)
| Role | Email | Portal Access |
| :--- | :--- | :--- |
| **Commander (`admin`)** | `admin@aegisalert.org` | Full GIS Command, HydroAI Studio, Simulator, Broadcast, Dispatch, Analytics |
| **Citizen (`citizen`)** | `citizen@aegisalert.org` | Live Climatic Weather, Geo-Targeted Advisories, Shelters, **🆘 SOS Button** |
| **Responder (`responder`)** | `responder@aegisalert.org` | Active Emergency Coordinates, Rescue Checklist, Field Status & Dispatch Orders |

---

## 📡 Key API Endpoints

| Endpoint | Method | Description |
| :--- | :---: | :--- |
| `/api/auth/signup` | `POST` | Register a role-based account (`admin`, `citizen`, `responder`) with password & phone |
| `/api/auth/login` | `POST` | Authenticate user with password verification & role enforcement |
| `/api/auth/location` | `POST` | Update user's active city / GPS coordinates |
| `/api/flood/indian-cities` | `GET` | List 12 supported Indian cities with river danger/warning marks |
| `/api/flood/live-predict` | `GET` | Fetch live weather API data & run hydrological flood risk prediction |
| `/api/flood/predict` | `POST` | Run custom 9-parameter flood prediction & 24h hydrograph |
| `/api/flood/facilities` | `GET` | Find nearby relief shelters, hospitals, fire depots & rescue bases |
| `/api/alerts` | `GET` / `POST` | Poll user alerts or broadcast geo-targeted evacuation advisory |
| `/api/alerts/dispatch-responders` | `POST` | Send direct tactical dispatch order to logged-in responders |
| `/api/alerts/sos` | `POST` | Trigger Citizen SOS distress pin + incident + WebSocket push |
| `/api/incidents` | `GET` / `POST` | Fetch responder missions (with distance & checklist) or log updates |

---

## 🧪 Running Tests
```bash
python tests/test_risk_engine.py
```
