"""Fault probability / normalized suspicion heatmap across distribution branches.

Computes normalized suspicion scores strictly from sensor observations and the
Z-bus physics localization residual—never from ground-truth fault configuration.
Explicitly distinguishes normalized suspicion weights from calibrated probabilities.
"""

from __future__ import annotations

import math
import time
from typing import Any

import numpy as np

from simulation.fault_generator import build_sensor_observations, get_scenario
from simulation.history_store import get_latest_simulation_for_network
from simulation.load_flow import run_load_flow
from simulation.network_model import get_network_definition

from .fault_detection import detect_fault
from .fault_localization import (
    _branch_path_features,
    _current_path_consistency_penalty,
    _extract_voltage_sag_vector,
    compute_network_zbus,
)


def _tier_and_color(score: float, rank: int, fault_detected: bool) -> tuple[str, str]:
    if not fault_detected:
        if score >= 0.12:
            return "Moderate", "#eab308"
        return "Low", "#10b981"
    if rank == 1 or score >= 0.30:
        return "Highest", "#ef4444"
    if score >= 0.10 or (rank <= 3 and score >= 0.07):
        return "High", "#f97316"
    if score >= 0.025:
        return "Moderate", "#eab308"
    return "Low", "#10b981"


def compute_fault_probability_heatmap(
    network_id: str,
    mode: str = "fault",
    scenario_id: str | None = None,
    sensor_buses: list[str] | None = None,
    temperature: float = 0.05,
) -> dict[str, Any]:
    """Generate branch-level normalized fault suspicion distribution for heatmap display."""
    t0 = time.perf_counter()
    meta = get_network_definition(network_id)
    nid = meta["id"]
    mode_norm = (mode or "fault").strip().lower()
    if mode_norm not in ("fault", "normal"):
        raise ValueError("Heatmap mode must be 'fault' or 'normal'.")

    sensors = list(sensor_buses) if sensor_buses else list(meta["default_sensors"])
    normal_obs: dict[str, Any] | None = None
    fault_obs: dict[str, Any] | None = None
    used_scenario_id: str | None = None
    active_snapshot: dict[str, Any] | None = None

    if mode_norm == "normal":
        rec = get_latest_simulation_for_network(nid)
        lf = (rec or {}).get("loadflow_snapshot") or run_load_flow(nid, save_csv=False)
        normal_obs = build_sensor_observations(lf, sensors)
        fault_obs = build_sensor_observations(lf, sensors)
        active_snapshot = lf
    else:
        scn = None
        if scenario_id:
            scn = get_scenario(scenario_id)
            if scn["network_id"] != nid:
                raise ValueError(
                    f"Scenario '{scenario_id}' belongs to '{scn['network_id']}', not '{nid}'."
                )
        else:
            rec = get_latest_simulation_for_network(nid)
            if rec and rec.get("fault_result"):
                scn = rec["fault_result"]

        if scn:
            used_scenario_id = scn.get("scenario_id")
            active_snapshot = scn.get("fault_snapshot")
            if sensor_buses and scn.get("normal_snapshot") and scn.get("fault_snapshot"):
                normal_obs = build_sensor_observations(scn["normal_snapshot"], sensors)
                fault_obs = build_sensor_observations(scn["fault_snapshot"], sensors)
            else:
                normal_obs = scn["normal_observations"]
                fault_obs = scn["fault_observations"]
        else:
            # Fallback when no fault simulation exists yet: evaluate normal baseline (low green heatmap)
            lf = run_load_flow(nid, save_csv=False)
            normal_obs = build_sensor_observations(lf, sensors)
            fault_obs = build_sensor_observations(lf, sensors)
            active_snapshot = lf

    detection = detect_fault(
        normal_obs=normal_obs,
        fault_obs=fault_obs,
        noise_pct=float(fault_obs.get("noise_pct", 0.0)),
    )
    fault_detected = bool(detection["fault_detected"]) and mode_norm == "fault"

    bus_ids, z_bus = compute_network_zbus(nid)
    bus_idx = {bid: i for i, bid in enumerate(bus_ids)}
    available_sensors = fault_obs.get("sensor_buses_available", [])
    sensor_indices = [bus_idx[s] for s in available_sensors if s in bus_idx]
    tree = _branch_path_features(nid)
    paths = tree["paths"]

    v_meas, sag_map = _extract_voltage_sag_vector(normal_obs, fault_obs, available_sensors)
    meas_norm = float(np.linalg.norm(v_meas))
    v_meas_hat = v_meas / meas_norm if meas_norm > 1e-9 else v_meas

    norm_br_meas = normal_obs.get("branch_measurements", {})
    fault_br_meas = fault_obs.get("branch_measurements", {})

    faultable = [b for b in meta["branches"] if b.get("faultable", False)]
    non_faultable = [b for b in meta["branches"] if not b.get("faultable", False)]

    raw_entries: list[dict[str, Any]] = []
    alpha_grid = [0.15, 0.35, 0.5, 0.65, 0.85]

    for br in faultable:
        br_id = br["branch_id"]
        if not fault_detected or not sensor_indices or meas_norm <= 1e-9:
            # Normal operating condition -> baseline uniform tiny suspicion (Green)
            loss = 1.0
            v_err = 0.0
            cur_pen = 0.0
            best_alpha = 0.5
        else:
            u_idx = bus_idx[br["from_bus"]]
            v_idx = bus_idx[br["to_bus"]]
            cur_pen = _current_path_consistency_penalty(br, normal_obs, fault_obs, paths)
            best_v_err = float("inf")
            best_alpha = 0.5
            for a in alpha_grid:
                z_col = (1.0 - a) * z_bus[sensor_indices, u_idx] + a * z_bus[sensor_indices, v_idx]
                pred_mag = np.abs(z_col)
                p_norm = float(np.linalg.norm(pred_mag))
                pred_hat = pred_mag / p_norm if p_norm > 1e-9 else pred_mag
                err = float(np.linalg.norm(v_meas_hat - pred_hat)) ** 2
                if err < best_v_err:
                    best_v_err = err
                    best_alpha = a
            v_err = best_v_err
            loss = v_err + 0.45 * cur_pen

        # Supporting sensor observations & deviations for this branch
        path_nodes = set(paths.get(br["to_bus"], []))
        supporting = []
        for s_bus in available_sensors:
            v_drop = sag_map.get(s_bus, 0.0)
            rel = "Downstream/At Fault" if s_bus in path_nodes else "Upstream/Lateral"
            if v_drop > 0.01 or s_bus in (br["from_bus"], br["to_bus"]):
                supporting.append(
                    {
                        "bus_id": s_bus,
                        "voltage_deviation_pu": round(v_drop, 4),
                        "relation": rel,
                    }
                )
        supporting.sort(key=lambda x: x["voltage_deviation_pu"], reverse=True)

        # Direct branch current delta if monitored by adjacent sensor
        nb = norm_br_meas.get(br_id)
        fb = fault_br_meas.get(br_id)
        i_delta = (
            round(float(fb["i_max_amps"]) - float(nb["i_max_amps"]), 2)
            if nb and fb
            else None
        )

        raw_entries.append(
            {
                "branch_id": br_id,
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "estimated_alpha": best_alpha,
                "residual_loss": round(loss, 5),
                "voltage_residual": round(v_err, 5),
                "current_path_penalty": round(cur_pen, 4),
                "branch_current_delta_amps": i_delta,
                "supporting_sensors": supporting[:4],
                "faultable": True,
            }
        )

    # Convert losses into normalized suspicion scores summing to 1.0 when fault detected
    if fault_detected and raw_entries:
        min_loss = min(e["residual_loss"] for e in raw_entries)
        tau = max(0.05, float(temperature))
        weights = [math.exp(-(e["residual_loss"] - min_loss) / tau) for e in raw_entries]
        w_sum = sum(weights) or 1.0
        for e, w in zip(raw_entries, weights):
            e["suspicion_score"] = round(w / w_sum, 5)
            e["suspicion_pct"] = round((w / w_sum) * 100.0, 2)
    else:
        n_b = max(1, len(raw_entries))
        base_score = round(1.0 / n_b, 5)
        for e in raw_entries:
            e["suspicion_score"] = base_score
            e["suspicion_pct"] = round(base_score * 100.0, 2)

    raw_entries.sort(key=lambda x: x["suspicion_score"], reverse=True)
    for rank_idx, entry in enumerate(raw_entries, start=1):
        entry["rank"] = rank_idx
        tier, color = _tier_and_color(entry["suspicion_score"], rank_idx, fault_detected)
        entry["suspicion_tier"] = tier
        entry["color"] = color

    # Add non-faultable branches (transformers/ties/switches) with 0 suspicion for diagram completeness
    all_branches = list(raw_entries)
    for br in non_faultable:
        all_branches.append(
            {
                "branch_id": br["branch_id"],
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "estimated_alpha": 0.5,
                "residual_loss": None,
                "voltage_residual": None,
                "current_path_penalty": None,
                "branch_current_delta_amps": None,
                "supporting_sensors": [],
                "faultable": False,
                "suspicion_score": 0.0,
                "suspicion_pct": 0.0,
                "rank": len(raw_entries) + 1,
                "suspicion_tier": "Low",
                "color": "#64748b" if br["normally_open"] else "#10b981",
            }
        )

    top_five = raw_entries[:5]
    est_branch = top_five[0]["branch_id"] if (fault_detected and top_five) else None
    est_alpha = top_five[0]["estimated_alpha"] if (fault_detected and top_five) else None

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "network_id": nid,
        "mode": mode_norm,
        "scenario_id": used_scenario_id,
        "fault_detected": fault_detected,
        "detected_fault_type": detection["detected_fault_type"] if fault_detected else "NONE",
        "score_type": "NORMALIZED_SUSPICION_SCORE",
        "calibration_note": (
            "Values represent normalized Boltzmann suspicion scores derived from Z-bus voltage-sag "
            "and branch current-path residuals (sum = 100%), not statistically calibrated posterior probabilities."
        ),
        "estimated_branch_id": est_branch,
        "estimated_alpha": est_alpha,
        "top_suspected_branches": top_five,
        "branches": all_branches,
        "snapshot": active_snapshot,
        "detection": detection,
        "execution_time_ms": round(elapsed_ms, 2),
    }
