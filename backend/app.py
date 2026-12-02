"""GRIDGUARD 2.0 FastAPI backend server exposing OpenDSS simulation and analysis endpoints."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

# Ensure backend directory is importable whether launched from root or backend/
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from analysis.critical_loads import (
    analyze_critical_loads,
    get_load_catalog_for_network,
    update_load_priorities,
)
from analysis.fault_localization import localize_fault
from analysis.fault_prediction import analyze_fault_prediction, get_prediction_history
from analysis.network_reconfiguration import evaluate_network_reconfiguration
from analysis.performance import run_performance_evaluation
from analysis.probability_heatmap import compute_fault_probability_heatmap
from analysis.resilience_score import calculate_resilience_score, get_resilience_history
from analysis.robustness import run_robustness_analysis
from analysis.sensor_optimization import optimize_sensor_placement
from reports.report_generator import RESULTS_DIR, generate_engineering_report
from simulation.fault_generator import (
    build_sensor_observations,
    get_scenario,
    simulate_fault_scenario,
)
from simulation.history_store import (
    list_simulation_history,
    record_simulation_run,
)
from simulation.load_flow import run_load_flow
from simulation.network_model import get_network_catalog, is_opendss_available
from visualization.digital_twin_data import (
    build_digital_twin_state,
    get_digital_twin_network,
)

app = FastAPI(
    title="GRIDGUARD 2.0 API",
    description="Intelligent Power Distribution Fault Analysis and Localization Platform",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Pydantic Request Schemas
# ---------------------------------------------------------------------------
class LoadFlowRequest(BaseModel):
    network_id: str = Field(..., description="Target distribution feeder ID ('ieee33' or 'ieee13')")
    load_multiplier: float = Field(1.0, ge=0.3, le=2.0, description="Global load scaling factor")
    open_branches: list[str] = Field(default_factory=list)
    closed_ties: list[str] = Field(default_factory=list)
    save_csv: bool = True


class FaultSimRequest(BaseModel):
    network_id: str
    branch_id: str
    fault_type: str = Field("LG", description="LG, LL, LLG, or LLL")
    alpha: float = Field(0.5, ge=0.05, le=0.95)
    fault_resistance_ohm: float = Field(1.5, ge=0.001, le=500.0)
    fault_reactance_ohm: float = Field(0.2, ge=0.0, le=200.0)
    duration_ms: int = Field(120, ge=10, le=10000)
    load_multiplier: float = Field(1.0, ge=0.3, le=2.0)
    sensor_buses: list[str] | None = None
    noise_pct: float = Field(0.0, ge=0.0, le=15.0)
    missing_pct: float = Field(0.0, ge=0.0, le=75.0)


class LocalizeRequest(BaseModel):
    network_id: str
    scenario_id: str | None = None
    method: str = Field(
        "proposed_impedance_residual",
        description="proposed_impedance_residual | baseline_voltage_sag | ml_hybrid",
    )
    sensor_buses: list[str] | None = None
    voltage_drop_threshold_pu: float = Field(0.03, ge=0.005, le=0.5)
    normal_observations: dict[str, Any] | None = None
    fault_observations: dict[str, Any] | None = None


class SensorOptRequest(BaseModel):
    network_id: str
    num_sensors: int = Field(..., ge=1, le=32)
    candidate_buses: list[str] | None = None
    cost_per_sensor: float | None = Field(None, ge=0.0)
    seed: int = 42


class RobustnessRequest(BaseModel):
    network_id: str
    sensor_buses: list[str] | None = None
    max_noise_pct: float = Field(10.0, ge=0.0, le=15.0)
    load_min_pct: float = Field(50.0, ge=30.0, le=120.0)
    load_max_pct: float = Field(150.0, ge=80.0, le=180.0)
    max_missing_pct: float = Field(50.0, ge=0.0, le=75.0)
    trials_per_point: int = Field(6, ge=2, le=30)
    seed: int = 2026


class PerformanceRequest(BaseModel):
    network_id: str
    sensor_buses: list[str] | None = None
    test_scenarios: int = Field(24, ge=8, le=80)
    noise_pct: float = Field(2.0, ge=0.0, le=12.0)
    test_seed: int = 9001


class ReconfigureRequest(BaseModel):
    network_id: str
    faulted_branch_id: str
    load_multiplier: float = Field(1.0, ge=0.3, le=2.0)


class HeatmapRequest(BaseModel):
    network_id: str
    mode: str = Field("fault", description="'fault' or 'normal'")
    scenario_id: str | None = None
    sensor_buses: list[str] | None = None
    temperature: float = Field(0.05, ge=0.02, le=1.0)


class CriticalLoadsAnalyzeRequest(BaseModel):
    network_id: str
    faulted_branch_id: str | None = None
    load_multiplier: float = Field(1.0, ge=0.3, le=2.0)
    category_overrides: dict[str, str] | None = None
    evaluate_restoration: bool = True


class CriticalLoadsPrioritizeRequest(BaseModel):
    network_id: str
    category_overrides: dict[str, str] = Field(default_factory=dict)
    label_overrides: dict[str, str] | None = None


class PredictionAnalyzeRequest(BaseModel):
    network_id: str
    load_profile: list[float] | None = None
    append_single_multiplier: float | None = Field(None, ge=0.3, le=2.0)
    reset_history: bool = False


class ResilienceCalculateRequest(BaseModel):
    network_id: str
    sensor_buses: list[str] | None = None
    faulted_branch_id: str | None = None
    run_full_suite: bool = False
    localization_result: dict[str, Any] | None = None
    performance_result: dict[str, Any] | None = None
    sensor_result: dict[str, Any] | None = None
    critical_loads_result: dict[str, Any] | None = None
    recovery_result: dict[str, Any] | None = None
    robustness_result: dict[str, Any] | None = None


class ReportRequest(BaseModel):
    network_id: str
    engineer_name: str = "Power Systems Engineering Team"
    notes: str = ""
    loadflow_result: dict[str, Any] | None = None
    fault_result: dict[str, Any] | None = None
    localization_result: dict[str, Any] | None = None
    sensor_result: dict[str, Any] | None = None
    robustness_result: dict[str, Any] | None = None
    performance_result: dict[str, Any] | None = None
    recovery_result: dict[str, Any] | None = None
    prediction_result: dict[str, Any] | None = None
    critical_loads_result: dict[str, Any] | None = None
    resilience_result: dict[str, Any] | None = None


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health() -> dict[str, Any]:
    ok, ver = is_opendss_available()
    return {
        "status": "ok" if ok else "degraded",
        "service": "GRIDGUARD 2.0",
        "opendss_available": ok,
        "opendss_version": ver if ok else None,
        "error": None if ok else ver,
    }


@app.get("/api/networks")
def list_networks() -> dict[str, Any]:
    return {"networks": get_network_catalog()}


@app.post("/api/simulation/loadflow")
def api_load_flow(req: LoadFlowRequest) -> dict[str, Any]:
    try:
        res = run_load_flow(
            network_id=req.network_id,
            load_multiplier=req.load_multiplier,
            open_branches=set(req.open_branches),
            closed_ties=set(req.closed_ties),
            save_csv=req.save_csv,
        )
        hist = record_simulation_run(
            network_id=req.network_id,
            run_kind="loadflow",
            load_multiplier=req.load_multiplier,
            loadflow_snapshot=res,
            persist=req.save_csv,
        )
        res["simulation_id"] = hist["simulation_id"]
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/simulation/fault")
def api_simulate_fault(req: FaultSimRequest) -> dict[str, Any]:
    try:
        res = simulate_fault_scenario(
            network_id=req.network_id,
            branch_id=req.branch_id,
            fault_type=req.fault_type,
            alpha=req.alpha,
            fault_resistance_ohm=req.fault_resistance_ohm,
            fault_reactance_ohm=req.fault_reactance_ohm,
            duration_ms=req.duration_ms,
            load_multiplier=req.load_multiplier,
            sensor_buses=req.sensor_buses,
            noise_pct=req.noise_pct,
            missing_pct=req.missing_pct,
        )
        hist = record_simulation_run(
            network_id=req.network_id,
            run_kind="fault",
            load_multiplier=req.load_multiplier,
            loadflow_snapshot=res.get("normal_snapshot"),
            fault_result=res,
            sensor_buses=req.sensor_buses,
            simulation_id=res["scenario_id"],
            persist=True,
        )
        res["simulation_id"] = hist["simulation_id"]
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/analysis/localize")
def api_localize_fault(req: LocalizeRequest) -> dict[str, Any]:
    try:
        ground_truth = None
        if req.scenario_id:
            scn = get_scenario(req.scenario_id)
            if scn["network_id"] != req.network_id.strip().lower():
                raise ValueError(
                    f"Scenario '{req.scenario_id}' belongs to network '{scn['network_id']}', "
                    f"not '{req.network_id}'."
                )
            if req.sensor_buses and "normal_snapshot" in scn and "fault_snapshot" in scn:
                normal_obs = build_sensor_observations(scn["normal_snapshot"], req.sensor_buses)
                fault_obs = build_sensor_observations(scn["fault_snapshot"], req.sensor_buses)
            else:
                normal_obs = scn["normal_observations"]
                fault_obs = scn["fault_observations"]
            ground_truth = scn.get("fault_config")
        elif req.normal_observations and req.fault_observations:
            normal_obs = req.normal_observations
            fault_obs = req.fault_observations
        else:
            raise ValueError(
                "Provide either a valid 'scenario_id' or both 'normal_observations' and 'fault_observations'."
            )

        loc_res = localize_fault(
            network_id=req.network_id,
            normal_obs=normal_obs,
            fault_obs=fault_obs,
            method=req.method,
            voltage_drop_threshold_pu=req.voltage_drop_threshold_pu,
            ground_truth=ground_truth,
        )
        if req.scenario_id:
            record_simulation_run(
                network_id=req.network_id,
                run_kind="fault",
                localization_result=loc_res,
                simulation_id=req.scenario_id,
                persist=True,
            )
        return loc_res
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/analysis/sensors")
def api_optimize_sensors(req: SensorOptRequest) -> dict[str, Any]:
    try:
        return optimize_sensor_placement(
            network_id=req.network_id,
            num_sensors=req.num_sensors,
            candidate_buses=req.candidate_buses,
            cost_per_sensor=req.cost_per_sensor,
            seed=req.seed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/analysis/robustness")
def api_robustness(req: RobustnessRequest) -> dict[str, Any]:
    try:
        return run_robustness_analysis(
            network_id=req.network_id,
            sensor_buses=req.sensor_buses,
            max_noise_pct=req.max_noise_pct,
            load_min_pct=req.load_min_pct,
            load_max_pct=req.load_max_pct,
            max_missing_pct=req.max_missing_pct,
            trials_per_point=req.trials_per_point,
            seed=req.seed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/analysis/performance")
def api_performance(req: PerformanceRequest) -> dict[str, Any]:
    try:
        return run_performance_evaluation(
            network_id=req.network_id,
            sensor_buses=req.sensor_buses,
            test_scenarios=req.test_scenarios,
            noise_pct=req.noise_pct,
            test_seed=req.test_seed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/network/reconfigure")
def api_reconfigure(req: ReconfigureRequest) -> dict[str, Any]:
    try:
        res = evaluate_network_reconfiguration(
            network_id=req.network_id,
            faulted_branch_id=req.faulted_branch_id,
            load_multiplier=req.load_multiplier,
        )
        hist = record_simulation_run(
            network_id=req.network_id,
            run_kind="reconfig",
            load_multiplier=req.load_multiplier,
            loadflow_snapshot=res.get("pre_reconfig_loadflow"),
            recovery_result=res,
            persist=True,
        )
        res["simulation_id"] = hist["simulation_id"]
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/simulations/history")
def api_simulation_history(network_id: str | None = None, limit: int = 30) -> dict[str, Any]:
    return {"history": list_simulation_history(network_id=network_id, limit=limit)}


@app.get("/api/digital-twin/network")
def api_digital_twin_network(network_id: str = "ieee33") -> dict[str, Any]:
    try:
        return get_digital_twin_network(network_id=network_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/digital-twin/state")
def api_digital_twin_state(
    network_id: str = "ieee33",
    simulation_id: str | None = None,
    sensors: str | None = None,
) -> dict[str, Any]:
    try:
        sensor_list = [s.strip() for s in sensors.split(",") if s.strip()] if sensors else None
        return build_digital_twin_state(
            network_id=network_id,
            simulation_id=simulation_id,
            sensor_buses=sensor_list,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/analysis/probability-heatmap")
def api_probability_heatmap(req: HeatmapRequest) -> dict[str, Any]:
    try:
        return compute_fault_probability_heatmap(
            network_id=req.network_id,
            mode=req.mode,
            scenario_id=req.scenario_id,
            sensor_buses=req.sensor_buses,
            temperature=req.temperature,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/critical-loads/analyze")
def api_critical_loads_analyze(req: CriticalLoadsAnalyzeRequest) -> dict[str, Any]:
    try:
        return analyze_critical_loads(
            network_id=req.network_id,
            faulted_branch_id=req.faulted_branch_id,
            load_multiplier=req.load_multiplier,
            category_overrides=req.category_overrides,
            evaluate_restoration=req.evaluate_restoration,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/critical-loads/prioritize")
def api_critical_loads_prioritize(req: CriticalLoadsPrioritizeRequest) -> dict[str, Any]:
    try:
        updated = update_load_priorities(
            network_id=req.network_id,
            category_overrides=req.category_overrides,
            label_overrides=req.label_overrides,
        )
        return {"network_id": req.network_id, "loads": updated}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/critical-loads/catalog")
def api_critical_loads_catalog(network_id: str = "ieee33") -> dict[str, Any]:
    try:
        return {"network_id": network_id, "loads": get_load_catalog_for_network(network_id)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/prediction/analyze")
def api_prediction_analyze(req: PredictionAnalyzeRequest) -> dict[str, Any]:
    try:
        return analyze_fault_prediction(
            network_id=req.network_id,
            load_profile=req.load_profile,
            append_single_multiplier=req.append_single_multiplier,
            reset_history=req.reset_history,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/prediction/history")
def api_prediction_history(network_id: str | None = None) -> dict[str, Any]:
    try:
        return get_prediction_history(network_id=network_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/resilience/calculate")
def api_resilience_calculate(req: ResilienceCalculateRequest) -> dict[str, Any]:
    try:
        return calculate_resilience_score(
            network_id=req.network_id,
            sensor_buses=req.sensor_buses,
            faulted_branch_id=req.faulted_branch_id,
            run_full_suite=req.run_full_suite,
            localization_result=req.localization_result,
            performance_result=req.performance_result,
            sensor_result=req.sensor_result,
            critical_loads_result=req.critical_loads_result,
            recovery_result=req.recovery_result,
            robustness_result=req.robustness_result,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/resilience/history")
def api_resilience_history(network_id: str | None = None) -> dict[str, Any]:
    try:
        return get_resilience_history(network_id=network_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/reports/generate")
def api_generate_report(req: ReportRequest) -> dict[str, Any]:
    try:
        return generate_engineering_report(
            network_id=req.network_id,
            engineer_name=req.engineer_name,
            notes=req.notes,
            loadflow_result=req.loadflow_result,
            fault_result=req.fault_result,
            localization_result=req.localization_result,
            sensor_result=req.sensor_result,
            robustness_result=req.robustness_result,
            performance_result=req.performance_result,
            recovery_result=req.recovery_result,
            prediction_result=req.prediction_result,
            critical_loads_result=req.critical_loads_result,
            resilience_result=req.resilience_result,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Report generation failed: {exc}") from exc


@app.get("/api/reports/download/{filename}")
def api_download_report(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    if safe_name != filename or not safe_name.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Invalid report filename.")
    file_path = (RESULTS_DIR / safe_name).resolve()
    if file_path.parent != RESULTS_DIR.resolve() or not file_path.exists():
        raise HTTPException(status_code=404, detail="Report file not found.")
    return FileResponse(
        path=str(file_path),
        media_type="application/pdf",
        filename=safe_name,
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=False)
