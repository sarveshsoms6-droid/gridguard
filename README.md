# GRIDGUARD 2.0 — Intelligent Power Distribution Fault Analysis & Localization Platform

An engineering-grade SCADA monitoring, simulation, fault localization, sensor placement, uncertainty analysis, and service restoration platform powered by **OpenDSS (`opendssdirect.py`)**, **FastAPI**, **NumPy/SciPy/Scikit-learn**, **ReportLab/Matplotlib**, and **React + Vite + Tailwind + Recharts + React Flow**.

---

## Architecture

```
gridguard/
├── backend/
│   ├── app.py                          # FastAPI REST endpoints & validation
│   ├── requirements.txt
│   ├── simulation/
│   │   ├── network_model.py            # IEEE 13-bus & IEEE 33-bus OpenDSS models
│   │   ├── load_flow.py                # AC load-flow solver & CSV export
│   │   ├── fault_generator.py          # Branch-split fault simulator (LG, LL, LLG, LLL)
│   │   └── history_store.py            # Isolated per-run simulation history store
│   ├── analysis/
│   │   ├── fault_detection.py          # Residual ΔV/ΔI & sequence classifier
│   │   ├── fault_localization.py       # Baseline, Z-bus signature residual, ML hybrid
│   │   ├── fault_prediction.py         # Pre-fault risk trend & IsolationForest scoring
│   │   ├── probability_heatmap.py      # Normalized branch suspicion distribution
│   │   ├── sensor_optimization.py      # Greedy + 1-Swap observability/separability
│   │   ├── critical_loads.py           # Priority load impact & OpenDSS-backed restoration
│   │   ├── robustness.py               # Noise, load, impedance & dropout sweeps
│   │   ├── performance.py              # Disjoint train/test benchmark & confusion matrix
│   │   ├── network_reconfiguration.py  # Radial FLISR switching & constraint validator
│   │   └── resilience_score.py         # Weighted Grid Resilience Score (F, S, C, U, T)
│   ├── visualization/
│   │   └── digital_twin_data.py        # Interactive Digital Twin state & topology builder
│   ├── reports/
│   │   └── report_generator.py         # Multi-page PDF report with Matplotlib plots
│   ├── data/
│   │   ├── scenarios/                  # JSON fault scenario snapshots
│   │   ├── history/                    # Isolated simulation history snapshots
│   │   └── results/                    # CSV load-flow exports & PDF reports
│   └── tests/
│       ├── test_gridguard.py           # Core OpenDSS & API engineering validation
│       └── test_advanced_features.py   # 10-scenario advanced module validation suite
└── frontend/
    └── src/
        ├── components/                 # NetworkDiagram (@xyflow/react), MetricCard, StatusBadge
        ├── charts/                     # EngineeringCharts (Recharts)
        ├── layouts/                    # ScadaLayout (14-module SCADA shell)
        ├── pages/                      # Overview, Digital Twin, Simulator, Faults, Heatmap, Prediction, Sensors, Critical Loads, Recovery, Robustness, Performance, Resilience, Reports, Settings
        └── services/                   # REST API client (api.js)
```

---

## Running Locally

### 1. Backend (FastAPI + OpenDSS)
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### 2. Frontend (React + Vite)
```powershell
cd frontend
npm run dev -- --port 5173
```

Open `http://127.0.0.1:5173` in your browser (Vite proxies `/api/*` directly to `http://127.0.0.1:8000`).

### 3. Run Engineering Validation Tests
```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests\test_gridguard.py -v
```
