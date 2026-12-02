"""OpenDSS electrical fault scenario generator and sanitized measurement extractor."""

from __future__ import annotations

import json
import math
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from .load_flow import _solve_dss, extract_circuit_measurements
from .network_model import DSS_LOCK, build_circuit, dss, get_network_definition

SCENARIOS_DIR = Path(__file__).resolve().parent.parent / "data" / "scenarios"
SCENARIOS_DIR.mkdir(parents=True, exist_ok=True)

# In-memory registry indexed by scenario_id
SCENARIO_STORE: dict[str, dict[str, Any]] = {}

_PHASE_NUM = {"A": 1, "B": 2, "C": 3}
VALID_FAULT_TYPES = {"LG", "LL", "LLG", "LLL"}


def _select_fault_phases(branch_phases: list[str], fault_type: str) -> list[str]:
    """Validate and select faulted phases consistent with branch conductor phases."""
    if fault_type not in VALID_FAULT_TYPES:
        raise ValueError(
            f"Invalid fault_type '{fault_type}'. Expected one of {sorted(VALID_FAULT_TYPES)}."
        )
    nph = len(branch_phases)
    if fault_type == "LG":
        if nph < 1:
            raise ValueError("Branch has no active phases for LG fault.")
        return [branch_phases[0]]
    if fault_type in ("LL", "LLG"):
        if nph < 2:
            raise ValueError(
                f"Cannot apply {fault_type} fault on single-phase branch (phases={branch_phases})."
            )
        if "B" in branch_phases and "C" in branch_phases:
            return ["B", "C"]
        return branch_phases[:2]
    # LLL
    if nph < 3:
        raise ValueError(
            f"Cannot apply 3-phase LLL fault on {nph}-phase lateral (phases={branch_phases})."
        )
    return ["A", "B", "C"]


def _apply_fault_elements(
    fault_type: str,
    fault_phases: list[str],
    r_ohm: float,
    x_ohm: float,
) -> list[str]:
    """Attach OpenDSS Reactor fault impedance elements at `_fault_node`."""
    elements: list[str] = []
    r_val = max(0.001, float(r_ohm))
    x_val = max(0.0, float(x_ohm))

    if fault_type == "LG":
        p = _PHASE_NUM[fault_phases[0]]
        dss.Text.Command(
            f"New Reactor.FaultZ1 bus1=_fault_node.{p} bus2=_fault_node.0 phases=1 "
            f"R={r_val:.6f} X={x_val:.6f}"
        )
        elements.append("Reactor.FaultZ1")
    elif fault_type == "LL":
        p1 = _PHASE_NUM[fault_phases[0]]
        p2 = _PHASE_NUM[fault_phases[1]]
        dss.Text.Command(
            f"New Reactor.FaultZ1 bus1=_fault_node.{p1} bus2=_fault_node.{p2} phases=1 "
            f"R={r_val:.6f} X={x_val:.6f}"
        )
        elements.append("Reactor.FaultZ1")
    elif fault_type == "LLG":
        for idx, ph_name in enumerate(fault_phases, start=1):
            p = _PHASE_NUM[ph_name]
            dss.Text.Command(
                f"New Reactor.FaultZ{idx} bus1=_fault_node.{p} bus2=_fault_node.0 phases=1 "
                f"R={r_val:.6f} X={x_val:.6f}"
            )
            elements.append(f"Reactor.FaultZ{idx}")
    elif fault_type == "LLL":
        for idx, ph_name in enumerate(fault_phases, start=1):
            p = _PHASE_NUM[ph_name]
            dss.Text.Command(
                f"New Reactor.FaultZ{idx} bus1=_fault_node.{p} bus2=_fault_node.0 phases=1 "
                f"R={r_val:.6f} X={x_val:.6f}"
            )
            elements.append(f"Reactor.FaultZ{idx}")

    return elements


def build_sensor_observations(
    snapshot: dict[str, Any],
    sensor_buses: list[str],
    noise_pct: float = 0.0,
    missing_pct: float = 0.0,
    rng: np.random.Generator | None = None,
) -> dict[str, Any]:
    """Extract ONLY measurements visible to deployed sensors, with optional noise/dropout.

    Crucially, this representation contains zero ground-truth fault coordinates.
    """
    if rng is None:
        rng = np.random.default_rng(42)

    sensor_set = {str(b) for b in sensor_buses}
    bus_meas: dict[str, Any] = {}
    missing_bus_set: set[str] = set()

    if missing_pct > 0 and len(sensor_set) > 1:
        n_drop = int(round((missing_pct / 100.0) * len(sensor_set)))
        n_drop = min(n_drop, max(0, len(sensor_set) - 1))
        if n_drop > 0:
            dropped = rng.choice(sorted(sensor_set), size=n_drop, replace=False)
            missing_bus_set = set(str(x) for x in dropped)

    noise_sigma = max(0.0, float(noise_pct)) / 100.0

    for b in snapshot["buses"]:
        bid = b["bus_id"]
        if bid not in sensor_set or bid in missing_bus_set:
            continue

        v_pu_noisy: dict[str, float | None] = {}
        for ph, val in b["v_pu_phases"].items():
            if val is None:
                v_pu_noisy[ph] = None
            else:
                pert = rng.normal(0.0, noise_sigma) if noise_sigma > 0 else 0.0
                v_pu_noisy[ph] = round(max(0.0, float(val) + pert), 6)

        active_vals = [v for v in v_pu_noisy.values() if v is not None]
        bus_meas[bid] = {
            "bus_id": bid,
            "base_kv_ln": b["base_kv_ln"],
            "v_pu_phases": v_pu_noisy,
            "v_angle_deg_phases": dict(b["v_angle_deg_phases"]),
            "v_min_pu": round(min(active_vals), 6) if active_vals else 0.0,
            "v_avg_pu": round(sum(active_vals) / len(active_vals), 6) if active_vals else 0.0,
        }

    branch_meas: dict[str, Any] = {}
    for br in snapshot["branches"]:
        # A sensor at from_bus or to_bus observes line current at that bus terminal
        if br["from_bus"] in sensor_set or br["to_bus"] in sensor_set:
            if br["from_bus"] in missing_bus_set and br["to_bus"] in missing_bus_set:
                continue
            i_noisy: dict[str, float | None] = {}
            for ph, val in br["i_amps_phases"].items():
                if val is None:
                    i_noisy[ph] = None
                else:
                    scale = 1.0 + (rng.normal(0.0, noise_sigma) if noise_sigma > 0 else 0.0)
                    i_noisy[ph] = round(max(0.0, float(val) * scale), 3)
            active_i = [v for v in i_noisy.values() if v is not None]
            branch_meas[br["branch_id"]] = {
                "branch_id": br["branch_id"],
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "i_amps_phases": i_noisy,
                "i_angle_deg_phases": dict(br["i_angle_deg_phases"]),
                "i_max_amps": round(max(active_i), 3) if active_i else 0.0,
            }

    return {
        "network_id": snapshot["network_id"],
        "sensor_buses_configured": sorted(sensor_set),
        "sensor_buses_available": sorted(bus_meas.keys()),
        "noise_pct": noise_pct,
        "missing_pct": missing_pct,
        "bus_measurements": bus_meas,
        "branch_measurements": branch_meas,
    }


def simulate_fault_scenario(
    network_id: str,
    branch_id: str,
    fault_type: str = "LG",
    alpha: float = 0.5,
    fault_resistance_ohm: float = 1.5,
    fault_reactance_ohm: float = 0.2,
    duration_ms: int = 120,
    load_multiplier: float = 1.0,
    sensor_buses: list[str] | None = None,
    noise_pct: float = 0.0,
    missing_pct: float = 0.0,
    seed: int | None = None,
    save_scenario: bool = True,
) -> dict[str, Any]:
    """Run pre-fault and post-fault OpenDSS simulations and capture measurements."""
    t_start = time.perf_counter()
    meta = get_network_definition(network_id)
    br_map = {b["branch_id"]: b for b in meta["branches"]}

    if branch_id not in br_map:
        raise ValueError(f"Unknown branch_id '{branch_id}' for network '{network_id}'.")
    br_meta = br_map[branch_id]
    if not br_meta.get("faultable", False):
        raise ValueError(
            f"Branch '{branch_id}' ({br_meta['kind']}) is not a faultable line section. "
            "Select an overhead or underground line branch."
        )
    if not (0.05 <= alpha <= 0.95):
        raise ValueError("alpha (fractional position along branch) must be in [0.05, 0.95].")
    if fault_resistance_ohm < 0.001 or fault_reactance_ohm < 0.0:
        raise ValueError("Fault resistance must be >= 0.001 Ohm and reactance >= 0 Ohm.")

    ft = fault_type.strip().upper()
    fault_phases = _select_fault_phases(br_meta["phases"], ft)
    sensors = list(sensor_buses) if sensor_buses else list(meta["default_sensors"])

    with DSS_LOCK:
        # 1. Pre-fault normal steady-state solve (includes regulator tap positions)
        build_circuit(network_id=network_id, load_multiplier=load_multiplier)
        norm_conv, norm_iter, norm_ms = _solve_dss()
        normal_snapshot = extract_circuit_measurements(
            meta=meta,
            converged=norm_conv,
            iterations=norm_iter,
            execution_time_ms=norm_ms,
        )

        # 2. Post-fault solve on split branch with Reactor fault impedance
        build_circuit(
            network_id=network_id,
            load_multiplier=load_multiplier,
            split_branch={"branch_id": branch_id, "alpha": alpha},
        )
        # First let regulators settle to pre-fault condition if any, then freeze taps
        if meta["id"] == "ieee13":
            dss.Text.Command("Set ControlMode=Static")
            dss.Solution.Solve()
        fault_elements = _apply_fault_elements(
            fault_type=ft,
            fault_phases=fault_phases,
            r_ohm=fault_resistance_ohm,
            x_ohm=fault_reactance_ohm,
        )
        t_f0 = time.perf_counter()
        # Mechanical LTCs do not operate during short sub-second fault duration
        dss.Text.Command("Set ControlMode=Off")
        dss.Text.Command("Set MaxIterations=100")
        dss.Solution.Solve()
        f_ms = (time.perf_counter() - t_f0) * 1000.0
        f_conv = bool(dss.Solution.Converged())
        f_iter = int(dss.Solution.Iterations())

        # Extract true fault current at the fault element(s)
        fault_currents: list[float] = []
        for felem in fault_elements:
            if dss.Circuit.SetActiveElement(felem) >= 0:
                cmag = list(dss.CktElement.CurrentsMagAng())
                if cmag:
                    fault_currents.append(float(cmag[0]))
        fault_current_amps = max(fault_currents) if fault_currents else 0.0

        fault_snapshot = extract_circuit_measurements(
            meta=meta,
            converged=f_conv,
            iterations=f_iter,
            execution_time_ms=f_ms,
            skip_branch_id=branch_id,
        )

    rng = np.random.default_rng(seed if seed is not None else 2026)
    normal_obs = build_sensor_observations(
        normal_snapshot, sensors, noise_pct=0.0, missing_pct=0.0, rng=rng
    )
    fault_obs = build_sensor_observations(
        fault_snapshot, sensors, noise_pct=noise_pct, missing_pct=missing_pct, rng=rng
    )

    scenario_id = f"scn_{uuid.uuid4().hex[:10]}"
    total_ms = (time.perf_counter() - t_start) * 1000.0

    record = {
        "scenario_id": scenario_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "network_id": meta["id"],
        "fault_config": {
            "branch_id": branch_id,
            "from_bus": br_meta["from_bus"],
            "to_bus": br_meta["to_bus"],
            "fault_type": ft,
            "fault_phases": fault_phases,
            "alpha": round(float(alpha), 4),
            "fault_resistance_ohm": float(fault_resistance_ohm),
            "fault_reactance_ohm": float(fault_reactance_ohm),
            "duration_ms": int(duration_ms),
            "load_multiplier": float(load_multiplier),
        },
        "fault_current_amps": round(fault_current_amps, 2),
        "simulation_time_ms": round(total_ms, 2),
        "normal_snapshot": normal_snapshot,
        "fault_snapshot": fault_snapshot,
        "normal_observations": normal_obs,
        "fault_observations": fault_obs,
    }

    SCENARIO_STORE[scenario_id] = record
    if save_scenario:
        out_path = SCENARIOS_DIR / f"{scenario_id}.json"
        # Persist reproducible configuration + compact observations (avoid giant files)
        compact = {
            "scenario_id": scenario_id,
            "created_at": record["created_at"],
            "network_id": record["network_id"],
            "fault_config": record["fault_config"],
            "fault_current_amps": record["fault_current_amps"],
            "normal_observations": normal_obs,
            "fault_observations": fault_obs,
        }
        out_path.write_text(json.dumps(compact, indent=2), encoding="utf-8")

    return record


def get_scenario(scenario_id: str) -> dict[str, Any]:
    """Retrieve a stored fault scenario by ID."""
    if scenario_id in SCENARIO_STORE:
        return SCENARIO_STORE[scenario_id]
    path = SCENARIOS_DIR / f"{scenario_id}.json"
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        SCENARIO_STORE[scenario_id] = data
        return data
    raise KeyError(f"Scenario '{scenario_id}' not found. Run /api/simulation/fault first.")
