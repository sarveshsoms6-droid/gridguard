"""Comprehensive engineering & API integration test suite for GRIDGUARD 2.0."""

from __future__ import annotations

import math
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import app  # noqa: E402

client = TestClient(app)


def test_health_and_networks():
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    h = r_health.json()
    assert h["opendss_available"] is True
    assert h["status"] == "ok"

    r_nets = client.get("/api/networks")
    assert r_nets.status_code == 200
    nets = r_nets.json()["networks"]
    ids = {n["id"] for n in nets}
    assert {"ieee33", "ieee13"}.issubset(ids)


@pytest.mark.parametrize("network_id", ["ieee33", "ieee13"])
def test_load_flow_engineering_units_and_benchmarks(network_id: str):
    resp = client.post(
        "/api/simulation/loadflow",
        json={"network_id": network_id, "load_multiplier": 1.0, "save_csv": False},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["converged"] is True
    summary = data["summary"]

    # Check KCL / energy balance: P_gen ~= P_load + P_loss
    assert math.isclose(
        summary["total_gen_kw"],
        summary["total_load_kw"] + summary["total_loss_kw"],
        rel_tol=0.01,
    )

    if network_id == "ieee33":
        # Baran & Wu 1989 reference: total load ~3715 kW, loss ~203 kW, Vmin ~0.910 at Bus 18
        assert 3705.0 <= summary["total_load_kw"] <= 3720.0
        assert 195.0 <= summary["total_loss_kw"] <= 212.0
        assert summary["min_bus_id"] == "18"
        assert 0.90 <= summary["min_bus_voltage_pu"] <= 0.92
    else:
        # IEEE 13-bus reference: unbalanced spot+distributed ~3453 kW
        assert 3400.0 <= summary["total_load_kw"] <= 3550.0
        assert 100.0 <= summary["total_loss_kw"] <= 165.0

    # Check L-N vs L-L voltage consistency on 3-phase energized bus
    b3 = next(
        b for b in data["buses"]
        if (not b["is_source"]) and b["v_pu_phases"]["A"] and b["v_pu_phases"]["B"] and b["v_pu_phases"]["C"]
    )
    # Near-balanced L-L voltage should be ~sqrt(3) * L-N voltage within unbalance tolerance
    assert b3["v_ll_kv"]["AB"] is not None
    ratio = b3["v_ll_kv"]["AB"] / b3["v_kv_ln_phases"]["A"]
    assert 1.55 <= ratio <= 1.90


@pytest.mark.parametrize(
    "network_id,branch_id,fault_type,alpha",
    [
        ("ieee33", "L6", "LG", 0.35),
        ("ieee33", "L12", "LL", 0.60),
        ("ieee33", "L20", "LLG", 0.45),
        ("ieee33", "L28", "LLL", 0.70),
        ("ieee13", "670671", "LG", 0.40),
        ("ieee13", "692675", "LLL", 0.55),
    ],
)
def test_fault_simulation_and_blind_localization_all_types(
    network_id: str, branch_id: str, fault_type: str, alpha: float
):
    sim_resp = client.post(
        "/api/simulation/fault",
        json={
            "network_id": network_id,
            "branch_id": branch_id,
            "fault_type": fault_type,
            "alpha": alpha,
            "fault_resistance_ohm": 1.2,
            "fault_reactance_ohm": 0.2,
            "duration_ms": 120,
            "load_multiplier": 1.0,
        },
    )
    assert sim_resp.status_code == 200
    sim = sim_resp.json()
    assert sim["fault_current_amps"] > 100.0

    # Anti-leakage check: sensor_observations must NOT contain ground-truth keys
    assert "branch_id" not in sim["fault_observations"]
    assert "alpha" not in sim["fault_observations"]

    loc_resp = client.post(
        "/api/analysis/localize",
        json={
            "network_id": network_id,
            "scenario_id": sim["scenario_id"],
            "method": "proposed_impedance_residual",
        },
    )
    assert loc_resp.status_code == 200
    loc = loc_resp.json()
    assert loc["detection"]["fault_detected"] is True
    assert loc["detection"]["detected_fault_type"] == fault_type
    assert loc["hop_error"] == 0
    assert loc["exact_branch_match"] is True
    assert loc["localization_error_km"] < 0.75


def test_fault_validation_errors():
    # LLL fault on 1-phase lateral 684611 (phase C only) must fail cleanly with 400
    resp = client.post(
        "/api/simulation/fault",
        json={
            "network_id": "ieee13",
            "branch_id": "684611",
            "fault_type": "LLL",
            "alpha": 0.5,
        },
    )
    assert resp.status_code == 400
    assert "lateral" in resp.json()["detail"].lower()

    # Unknown network must return 400
    bad_net = client.post("/api/simulation/loadflow", json={"network_id": "ieee999"})
    assert bad_net.status_code == 400


def test_sensor_optimization():
    resp = client.post(
        "/api/analysis/sensors",
        json={
            "network_id": "ieee33",
            "num_sensors": 5,
            "cost_per_sensor": 3500,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["recommended_buses"]) == 5
    assert data["estimated_total_cost"] == 17500.0
    assert data["optimized"]["coverage_pct"] >= data["baseline_uniform"]["coverage_pct"]
    assert "Global optimality is not mathematically claimed" in data["optimality_note"]


def test_robustness_and_performance():
    r_rob = client.post(
        "/api/analysis/robustness",
        json={
            "network_id": "ieee33",
            "max_noise_pct": 8.0,
            "load_min_pct": 60.0,
            "load_max_pct": 140.0,
            "max_missing_pct": 40.0,
            "trials_per_point": 3,
        },
    )
    assert r_rob.status_code == 200
    rob = r_rob.json()
    assert rob["data_provenance"] == "SIMULATED_OPENDSS_MONTE_CARLO"
    assert len(rob["noise_sweep"]) == 5
    assert len(rob["load_sweep"]) == 5
    assert len(rob["impedance_sweep"]) == 5
    assert len(rob["missing_sweep"]) == 5

    r_perf = client.post(
        "/api/analysis/performance",
        json={"network_id": "ieee33", "test_scenarios": 12, "noise_pct": 2.0},
    )
    assert r_perf.status_code == 200
    perf = r_perf.json()
    assert len(perf["comparisons"]) == 4
    cm = perf["confusion_matrix"]
    assert sum(sum(row) for row in cm["matrix"]) == perf["test_scenarios_count"]


def test_network_reconfiguration_supported_and_unsupported():
    # Supported tie restoration on IEEE 33-bus branch L6 (6->7)
    r33 = client.post(
        "/api/network/reconfigure",
        json={"network_id": "ieee33", "faulted_branch_id": "L6"},
    )
    assert r33.status_code == 200
    d33 = r33.json()
    assert d33["restoration_supported"] is True
    assert d33["radiality_preserved"] is True
    assert len(d33["closed_ties"]) >= 1
    assert len(d33["downstream_restored_buses"]) > 0
    assert d33["unrestored_load_kw"] == 0.0

    # Unsupported feeder-head isolation on IEEE 33-bus L1 (1->2)
    r33_head = client.post(
        "/api/network/reconfigure",
        json={"network_id": "ieee33", "faulted_branch_id": "L1"},
    )
    assert r33_head.status_code == 200
    assert r33_head.json()["restoration_supported"] is False

    # Unsupported radial feeder IEEE 13-bus
    r13 = client.post(
        "/api/network/reconfigure",
        json={"network_id": "ieee13", "faulted_branch_id": "670671"},
    )
    assert r13.status_code == 200
    d13 = r13.json()
    assert d13["restoration_supported"] is False
    assert "no normally-open tie switches" in d13["engineering_explanation"].lower()


def test_report_generation_and_download():
    lf = client.post(
        "/api/simulation/loadflow",
        json={"network_id": "ieee33", "save_csv": False},
    ).json()
    fault = client.post(
        "/api/simulation/fault",
        json={"network_id": "ieee33", "branch_id": "L6", "fault_type": "LG", "alpha": 0.4},
    ).json()
    loc = client.post(
        "/api/analysis/localize",
        json={"network_id": "ieee33", "scenario_id": fault["scenario_id"]},
    ).json()

    rep_resp = client.post(
        "/api/reports/generate",
        json={
            "network_id": "ieee33",
            "engineer_name": "Test Engineer",
            "loadflow_result": lf,
            "fault_result": fault,
            "localization_result": loc,
        },
    )
    assert rep_resp.status_code == 200
    rep = rep_resp.json()
    assert rep["filename"].endswith(".pdf")
    assert rep["size_bytes"] > 5000

    dl_resp = client.get(f"/api/reports/download/{rep['filename']}")
    assert dl_resp.status_code == 200
    assert dl_resp.content.startswith(b"%PDF-")
