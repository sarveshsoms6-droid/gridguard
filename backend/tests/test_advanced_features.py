"""Comprehensive 10-scenario validation & regression suite for GRIDGUARD 2.0 advanced modules."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import app  # noqa: E402

client = TestClient(app)


def test_scenario_1_normal_network_operation():
    lf = client.post(
        "/api/simulation/loadflow",
        json={"network_id": "ieee33", "load_multiplier": 1.0, "save_csv": False},
    )
    assert lf.status_code == 200
    lf_data = lf.json()
    assert lf_data["converged"] is True
    assert "simulation_id" in lf_data

    # Digital Twin mirrors normal state
    twin_net = client.get("/api/digital-twin/network?network_id=ieee33").json()
    assert twin_net["network_id"] == "ieee33"
    assert len(twin_net["switches"]) == 5

    twin_state = client.get("/api/digital-twin/state?network_id=ieee33").json()
    assert twin_state["mode"] == "LOADFLOW_STEADY_STATE"
    assert len(twin_state["buses"]) == 33

    # Normal heatmap has low suspicion & fault_detected == False
    hm_norm = client.post(
        "/api/analysis/probability-heatmap",
        json={"network_id": "ieee33", "mode": "normal"},
    ).json()
    assert hm_norm["fault_detected"] is False
    assert hm_norm["top_suspected_branches"][0]["suspicion_tier"] == "Low"


def test_scenario_2_and_3_increasing_load_and_overloaded_branch():
    # Scenario 2: Steady low load vs increasing stress
    p_steady = client.post(
        "/api/prediction/analyze",
        json={"network_id": "ieee33", "load_profile": [0.70, 0.75, 0.80], "reset_history": True},
    ).json()
    assert p_steady["summary"]["critical_risk_branches"] == 0

    # Scenario 3: High load ramp causing branch thermal overload (>100%)
    p_stress = client.post(
        "/api/prediction/analyze",
        json={
            "network_id": "ieee33",
            "load_profile": [0.90, 1.20, 1.50, 1.85],
            "reset_history": True,
        },
    ).json()
    top_br = p_stress["branches"][0]
    assert top_br["latest_loading_pct"] > 95.0
    assert top_br["risk_score"] > p_steady["summary"]["highest_risk_score"]
    assert p_stress["summary"]["critical_risk_branches"] >= 1
    assert len(p_stress["buses"]) == 32
    assert p_stress["buses"][0]["latest_voltage_deviation_pu"] > 0.0
    assert any(
        "loading" in r.lower() or "critical" in r.lower() for r in top_br["reasons"]
    )

    hist = client.get("/api/prediction/history?network_id=ieee33").json()
    assert len(hist["runs"]) >= 2


def test_scenarios_4_5_6_faults_and_heatmap_updates():
    for branch_id, fault_type in [("L6", "LG"), ("L12", "LL"), ("L28", "LLL")]:
        sim = client.post(
            "/api/simulation/fault",
            json={
                "network_id": "ieee33",
                "branch_id": branch_id,
                "fault_type": fault_type,
                "alpha": 0.45,
                "fault_resistance_ohm": 1.0,
            },
        )
        assert sim.status_code == 200
        scn = sim.json()

        hm = client.post(
            "/api/analysis/probability-heatmap",
            json={"network_id": "ieee33", "mode": "fault", "scenario_id": scn["scenario_id"]},
        ).json()
        assert hm["fault_detected"] is True
        assert hm["detected_fault_type"] == fault_type
        assert hm["score_type"] == "NORMALIZED_SUSPICION_SCORE"
        assert hm["top_suspected_branches"][0]["suspicion_pct"] < 100.0
        assert hm["estimated_branch_id"] == branch_id

        # Digital twin highlights faulted branch
        twin_st = client.get(
            f"/api/digital-twin/state?network_id=ieee33&simulation_id={scn['simulation_id']}"
        ).json()
        assert twin_st["faulted_branch_id"] == branch_id
        fault_br_state = next(b for b in twin_st["branches"] if b["branch_id"] == branch_id)
        assert fault_br_state["visual_state"] == "FAULT"


def test_scenarios_7_and_8_missing_sensors_and_measurement_noise():
    sim_noisy = client.post(
        "/api/simulation/fault",
        json={
            "network_id": "ieee33",
            "branch_id": "L14",
            "fault_type": "LG",
            "alpha": 0.5,
            "noise_pct": 5.0,
            "missing_pct": 33.0,
        },
    ).json()
    obs = sim_noisy["fault_observations"]
    assert len(obs["sensor_buses_available"]) < len(obs["sensor_buses_configured"])

    loc = client.post(
        "/api/analysis/localize",
        json={"network_id": "ieee33", "scenario_id": sim_noisy["scenario_id"]},
    ).json()
    assert loc["detection"]["fault_detected"] is True
    assert loc["hop_error"] <= 2

    hm = client.post(
        "/api/analysis/probability-heatmap",
        json={"network_id": "ieee33", "mode": "fault", "scenario_id": sim_noisy["scenario_id"]},
    ).json()
    assert len(hm["top_suspected_branches"]) == 5


def test_scenarios_9_and_10_critical_loads_and_restoration():
    # Scenario 9 & 10 on IEEE 33-bus (tie restoration feasible)
    cl33 = client.post(
        "/api/critical-loads/analyze",
        json={"network_id": "ieee33", "faulted_branch_id": "L6", "evaluate_restoration": True},
    ).json()
    assert cl33["summary"]["critical_affected_loads"] >= 2
    assert cl33["summary"]["critical_affected_demand_kw"] > 0
    assert cl33["recovery_summary"]["restoration_supported"] is True
    assert cl33["summary"]["restorable_critical_pct"] == 100.0

    # Verify non-restoration on radial IEEE 13-bus even for Critical loads
    cl13 = client.post(
        "/api/critical-loads/analyze",
        json={"network_id": "ieee13", "faulted_branch_id": "670671", "evaluate_restoration": True},
    ).json()
    assert cl13["recovery_summary"]["restoration_supported"] is False
    assert cl13["summary"]["restorable_critical_pct"] == 0.0
    ld671 = next(l for l in cl13["loads"] if l["load_id"] == "LD_671")
    assert ld671["category"] == "Critical"
    assert ld671["restoration_status"] == "UNRESTORED"


def test_resilience_provisional_and_complete():
    # Provisional score with only critical loads
    cl33 = client.post(
        "/api/critical-loads/analyze",
        json={"network_id": "ieee33", "faulted_branch_id": "L6"},
    ).json()
    prov = client.post(
        "/api/resilience/calculate",
        json={
            "network_id": "ieee33",
            "critical_loads_result": cl33,
            "run_full_suite": False,
        },
    ).json()
    assert prov["is_provisional"] is True
    assert prov["available_weight_pct"] == 25.0
    assert prov["overall_score"] is not None

    # Full suite resilience score
    full = client.post(
        "/api/resilience/calculate",
        json={"network_id": "ieee33", "faulted_branch_id": "L6", "run_full_suite": True},
    ).json()
    assert full["is_provisional"] is False
    assert full["available_weight_pct"] == 100.0
    assert 0.0 <= full["overall_score"] <= 100.0
    assert len(full["comparison_stages"]) >= 2

    # Reset LD_18 override clean-up isn't needed but check history endpoint
    hist = client.get("/api/resilience/history?network_id=ieee33").json()
    assert len(hist["history"]) >= 2
