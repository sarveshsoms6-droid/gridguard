"""Robustness and Monte Carlo uncertainty analysis across OpenDSS fault simulations."""

from __future__ import annotations

import time
from typing import Any

import numpy as np

from simulation.fault_generator import build_sensor_observations, simulate_fault_scenario
from simulation.load_flow import run_load_flow
from simulation.network_model import get_network_definition

from .fault_detection import detect_fault
from .fault_localization import localize_fault


def _safe_prf(tp: int, fp: int, fn: int) -> tuple[float, float, float]:
    prec = tp / (tp + fp) if (tp + fp) > 0 else 1.0
    rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
    return prec, rec, f1


def _sample_branches(meta: dict[str, Any], count: int) -> list[dict[str, Any]]:
    faultable = [b for b in meta["branches"] if b.get("faultable", False)]
    idxs = np.linspace(0, len(faultable) - 1, min(count, len(faultable)), dtype=int)
    return [faultable[int(i)] for i in idxs]


def _pick_valid_fault_type(br: dict[str, Any], idx: int) -> str:
    ft = ["LG", "LL", "LLG", "LLL"][idx % 4]
    nph = len(br["phases"])
    if nph < 2:
        return "LG"
    if nph < 3 and ft == "LLL":
        return "LLG"
    return ft


def run_robustness_analysis(
    network_id: str,
    sensor_buses: list[str] | None = None,
    max_noise_pct: float = 10.0,
    load_min_pct: float = 50.0,
    load_max_pct: float = 150.0,
    max_missing_pct: float = 50.0,
    trials_per_point: int = 6,
    seed: int = 2026,
) -> dict[str, Any]:
    """Run controlled OpenDSS robustness sweeps across noise, load, impedance, and dropout."""
    t0 = time.perf_counter()
    if not (0.0 <= max_noise_pct <= 15.0):
        raise ValueError("max_noise_pct must be between 0 and 15%.")
    if not (30.0 <= load_min_pct <= load_max_pct <= 180.0):
        raise ValueError("Load variation bounds must satisfy 30% <= load_min_pct <= load_max_pct <= 180%.")
    if not (0.0 <= max_missing_pct <= 75.0):
        raise ValueError("max_missing_pct must be between 0 and 75%.")
    if not (2 <= trials_per_point <= 30):
        raise ValueError("trials_per_point must be between 2 and 30.")

    meta = get_network_definition(network_id)
    sensors = list(sensor_buses) if sensor_buses else list(meta["default_sensors"])
    rng = np.random.default_rng(seed)

    # Pre-solve base fault scenarios & normal baseline for fast Monte Carlo noise/dropout sweeps
    sampled_branches = _sample_branches(meta, trials_per_point)
    base_fault_scenarios: list[dict[str, Any]] = []
    for idx, br in enumerate(sampled_branches):
        ft = _pick_valid_fault_type(br, idx)
        alpha = float(0.25 + 0.5 * ((idx % 3) / 2.0))
        base_fault_scenarios.append(
            simulate_fault_scenario(
                network_id=network_id,
                branch_id=br["branch_id"],
                fault_type=ft,
                alpha=alpha,
                fault_resistance_ohm=1.5,
                fault_reactance_ohm=0.2,
                load_multiplier=1.0,
                sensor_buses=sensors,
                save_scenario=False,
            )
        )
    normal_lf = run_load_flow(network_id=network_id, load_multiplier=1.0, save_csv=False)

    total_tp = 0
    total_fp = 0
    total_fn = 0
    all_errors_km: list[float] = []
    failed_cases = 0
    total_scenarios = 0

    # ------------------------------------------------------------------
    # 1. Measurement Noise Sweep (0 -> max_noise_pct)
    # ------------------------------------------------------------------
    noise_points = np.linspace(0.0, max_noise_pct, 5)
    noise_sweep: list[dict[str, Any]] = []
    for n_pct in noise_points:
        n_val = round(float(n_pct), 2)
        thresh_v = max(0.03, (n_val / 100.0) * 2.6 + 0.015)
        tp = fp = fn = 0
        correct = 0
        errs = []

        for scn in base_fault_scenarios:
            total_scenarios += 1
            n_obs = build_sensor_observations(scn["normal_snapshot"], sensors, noise_pct=0.0)
            f_obs = build_sensor_observations(
                scn["fault_snapshot"], sensors, noise_pct=n_val, rng=rng
            )
            loc = localize_fault(
                network_id=network_id,
                normal_obs=n_obs,
                fault_obs=f_obs,
                voltage_drop_threshold_pu=thresh_v,
                ground_truth=scn["fault_config"],
            )
            if loc["detection"]["fault_detected"]:
                tp += 1
            else:
                fn += 1
            if loc["exact_branch_match"]:
                correct += 1
            if (not loc["detection"]["fault_detected"]) or loc["hop_error"] > 1:
                failed_cases += 1
            errs.append(loc["localization_error_km"])
            all_errors_km.append(loc["localization_error_km"])

        # Add 2 no-fault noisy negative checks per sweep point for real FP tracking
        for _ in range(2):
            total_scenarios += 1
            n_obs = build_sensor_observations(normal_lf, sensors, noise_pct=0.0)
            neg_obs = build_sensor_observations(normal_lf, sensors, noise_pct=n_val, rng=rng)
            det = detect_fault(n_obs, neg_obs, voltage_drop_threshold_pu=thresh_v, noise_pct=n_val)
            if det["fault_detected"]:
                fp += 1

        prec, rec, f1 = _safe_prf(tp, fp, fn)
        total_tp += tp
        total_fp += fp
        total_fn += fn
        noise_sweep.append(
            {
                "noise_pct": n_val,
                "accuracy_pct": round((correct / len(base_fault_scenarios)) * 100.0, 2),
                "mean_error_km": round(float(np.mean(errs)), 4),
                "f1_pct": round(f1 * 100.0, 2),
            }
        )

    # ------------------------------------------------------------------
    # 2. Load Variation Sweep (load_min_pct -> load_max_pct)
    # ------------------------------------------------------------------
    load_points = np.linspace(load_min_pct, load_max_pct, 5)
    load_sweep: list[dict[str, Any]] = []
    for l_pct in load_points:
        l_mult = float(l_pct) / 100.0
        correct = 0
        errs = []
        tp = fn = 0
        for idx, br in enumerate(sampled_branches[: min(4, len(sampled_branches))]):
            total_scenarios += 1
            ft = _pick_valid_fault_type(br, idx)
            scn = simulate_fault_scenario(
                network_id=network_id,
                branch_id=br["branch_id"],
                fault_type=ft,
                alpha=0.5,
                fault_resistance_ohm=1.5,
                fault_reactance_ohm=0.2,
                load_multiplier=l_mult,
                sensor_buses=sensors,
                noise_pct=1.0,
                seed=seed + idx,
                save_scenario=False,
            )
            loc = localize_fault(
                network_id=network_id,
                normal_obs=scn["normal_observations"],
                fault_obs=scn["fault_observations"],
                ground_truth=scn["fault_config"],
            )
            if loc["detection"]["fault_detected"]:
                tp += 1
            else:
                fn += 1
            if loc["exact_branch_match"]:
                correct += 1
            if (not loc["detection"]["fault_detected"]) or loc["hop_error"] > 1:
                failed_cases += 1
            errs.append(loc["localization_error_km"])
            all_errors_km.append(loc["localization_error_km"])

        total_tp += tp
        total_fn += fn
        n_eval = min(4, len(sampled_branches))
        load_sweep.append(
            {
                "load_pct": round(float(l_pct), 1),
                "accuracy_pct": round((correct / n_eval) * 100.0, 2),
                "mean_error_km": round(float(np.mean(errs)), 4),
            }
        )

    # ------------------------------------------------------------------
    # 3. Fault Impedance Sweep (0.1 -> 50.0 Ohm)
    # ------------------------------------------------------------------
    rf_points = [0.1, 2.0, 10.0, 25.0, 50.0]
    impedance_sweep: list[dict[str, Any]] = []
    rf_thresh_v = 0.042  # ~2.8 sigma above 1.5% measurement noise floor
    for rf in rf_points:
        tp = fp = fn = 0
        errs = []
        for idx, br in enumerate(sampled_branches[: min(4, len(sampled_branches))]):
            total_scenarios += 1
            ft = _pick_valid_fault_type(br, idx)
            scn = simulate_fault_scenario(
                network_id=network_id,
                branch_id=br["branch_id"],
                fault_type=ft,
                alpha=0.5,
                fault_resistance_ohm=rf,
                fault_reactance_ohm=0.2,
                load_multiplier=1.0,
                sensor_buses=sensors,
                noise_pct=1.5,
                seed=seed + 100 + idx,
                save_scenario=False,
            )
            loc = localize_fault(
                network_id=network_id,
                normal_obs=scn["normal_observations"],
                fault_obs=scn["fault_observations"],
                voltage_drop_threshold_pu=rf_thresh_v,
                ground_truth=scn["fault_config"],
            )
            if loc["detection"]["fault_detected"]:
                tp += 1
            else:
                fn += 1
            if (not loc["detection"]["fault_detected"]) or loc["hop_error"] > 1:
                failed_cases += 1
            errs.append(loc["localization_error_km"])
            all_errors_km.append(loc["localization_error_km"])

        # Negative baseline checks at 1.5% noise
        for _ in range(2):
            total_scenarios += 1
            n_obs = build_sensor_observations(normal_lf, sensors, noise_pct=0.0)
            neg_obs = build_sensor_observations(normal_lf, sensors, noise_pct=1.5, rng=rng)
            if detect_fault(
                n_obs, neg_obs, voltage_drop_threshold_pu=rf_thresh_v, noise_pct=1.5
            )["fault_detected"]:
                fp += 1

        prec, rec, f1 = _safe_prf(tp, fp, fn)
        total_tp += tp
        total_fp += fp
        total_fn += fn
        impedance_sweep.append(
            {
                "resistance_ohm": rf,
                "precision_pct": round(prec * 100.0, 2),
                "recall_pct": round(rec * 100.0, 2),
                "f1_pct": round(f1 * 100.0, 2),
                "mean_error_km": round(float(np.mean(errs)), 4),
            }
        )

    # ------------------------------------------------------------------
    # 4. Missing Measurements Sweep (0 -> max_missing_pct)
    # ------------------------------------------------------------------
    missing_points = np.linspace(0.0, max_missing_pct, 5)
    missing_sweep: list[dict[str, Any]] = []
    for m_pct in missing_points:
        m_val = round(float(m_pct), 1)
        errs = []
        correct = 0
        for scn in base_fault_scenarios:
            total_scenarios += 1
            n_obs = build_sensor_observations(scn["normal_snapshot"], sensors)
            f_obs = build_sensor_observations(
                scn["fault_snapshot"],
                sensors,
                noise_pct=1.0,
                missing_pct=m_val,
                rng=rng,
            )
            loc = localize_fault(
                network_id=network_id,
                normal_obs=n_obs,
                fault_obs=f_obs,
                ground_truth=scn["fault_config"],
            )
            if loc["exact_branch_match"]:
                correct += 1
            if (not loc["detection"]["fault_detected"]) or loc["hop_error"] > 1:
                failed_cases += 1
            errs.append(loc["localization_error_km"])
            all_errors_km.append(loc["localization_error_km"])

        missing_sweep.append(
            {
                "missing_pct": m_val,
                "mean_error_km": round(float(np.mean(errs)), 4),
                "accuracy_pct": round((correct / len(base_fault_scenarios)) * 100.0, 2),
            }
        )

    prec, rec, f1 = _safe_prf(total_tp, total_fp, total_fn)
    mean_err = float(np.mean(all_errors_km)) if all_errors_km else 0.0
    std_err = float(np.std(all_errors_km)) if all_errors_km else 0.0
    degradation = max(0.0, noise_sweep[0]["accuracy_pct"] - noise_sweep[-1]["accuracy_pct"])

    if mean_err < 0.55 and std_err < 0.85 and f1 >= 0.88:
        uncertainty = "LOW"
    elif mean_err < 1.50 and f1 >= 0.72:
        uncertainty = "MODERATE"
    else:
        uncertainty = "HIGH"

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "network_id": meta["id"],
        "data_provenance": "SIMULATED_OPENDSS_MONTE_CARLO",
        "uncertainty_indicator": uncertainty,
        "noise_sweep": noise_sweep,
        "load_sweep": load_sweep,
        "impedance_sweep": impedance_sweep,
        "missing_sweep": missing_sweep,
        "summary": {
            "total_scenarios": total_scenarios,
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1_score": round(f1, 4),
            "mean_error_km": round(mean_err, 4),
            "error_std_km": round(std_err, 4),
            "failed_cases": failed_cases,
            "performance_degradation_pct": round(degradation, 2),
        },
        "execution_time_ms": round(elapsed_ms, 2),
    }
