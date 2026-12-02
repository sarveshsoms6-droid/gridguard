"""Quantitative performance evaluation module using held-out OpenDSS test scenarios."""

from __future__ import annotations

import time
from typing import Any

import numpy as np

from simulation.fault_generator import build_sensor_observations, simulate_fault_scenario
from simulation.load_flow import run_load_flow
from simulation.network_model import build_networkx_graph, get_network_definition

from .fault_detection import detect_fault
from .fault_localization import localize_fault


def _build_uniform_baseline_sensors(network_id: str, k: int) -> list[str]:
    import networkx as nx

    meta = get_network_definition(network_id)
    g = build_networkx_graph(network_id)
    non_src = [b["bus_id"] for b in meta["buses"] if not b["is_source"]]
    bfs = [n for n in nx.bfs_tree(g, meta["source_bus"]).nodes() if n in set(non_src)]
    if len(bfs) < k:
        return non_src[:k]
    step = len(bfs) / k
    chosen = [bfs[min(len(bfs) - 1, int((i + 0.5) * step))] for i in range(k)]
    uniq = list(dict.fromkeys(chosen))
    for b in bfs:
        if len(uniq) >= k:
            break
        if b not in uniq:
            uniq.append(b)
    return uniq


def run_performance_evaluation(
    network_id: str,
    sensor_buses: list[str] | None = None,
    test_scenarios: int = 24,
    noise_pct: float = 2.0,
    test_seed: int = 9001,
) -> dict[str, Any]:
    """Evaluate baseline, proposed, ML-hybrid, and random sensor placement on held-out faults.

    Training scenarios for the ML-hybrid model use synthetic Z-bus physics (seed=1337),
    while testing runs fresh OpenDSS simulations with randomized locations, fault types,
    impedances, and loads (seed=9001).
    """
    t0 = time.perf_counter()
    if not (8 <= test_scenarios <= 80):
        raise ValueError("test_scenarios must be between 8 and 80.")
    if not (0.0 <= noise_pct <= 12.0):
        raise ValueError("noise_pct must be between 0 and 12%.")

    meta = get_network_definition(network_id)
    opt_sensors = list(sensor_buses) if sensor_buses else list(meta["default_sensors"])
    k = max(1, len(opt_sensors))

    rng = np.random.default_rng(test_seed)
    non_source = [b["bus_id"] for b in meta["buses"] if not b["is_source"]]
    rand_sensors = [str(x) for x in rng.choice(non_source, size=min(k, len(non_source)), replace=False)]
    base_sensors = _build_uniform_baseline_sensors(network_id, min(k, len(non_source)))

    faultable = [b for b in meta["branches"] if b.get("faultable", False)]

    # Generate held-out OpenDSS fault scenarios
    fault_cases: list[dict[str, Any]] = []
    for idx in range(test_scenarios):
        br = faultable[int(rng.integers(0, len(faultable)))]
        ft_candidate = ["LG", "LL", "LLG", "LLL"][idx % 4]
        if len(br["phases"]) < 2:
            ft = "LG"
        elif len(br["phases"]) < 3 and ft_candidate == "LLL":
            ft = "LLG"
        else:
            ft = ft_candidate
        alpha = round(float(rng.uniform(0.12, 0.88)), 2)
        rf = round(float(rng.uniform(0.3, 6.0)), 2)
        xf = round(float(rng.uniform(0.05, 0.8)), 2)
        load_mult = round(float(rng.uniform(0.8, 1.2)), 2)

        fault_cases.append(
            simulate_fault_scenario(
                network_id=network_id,
                branch_id=br["branch_id"],
                fault_type=ft,
                alpha=alpha,
                fault_resistance_ohm=rf,
                fault_reactance_ohm=xf,
                load_multiplier=load_mult,
                sensor_buses=opt_sensors,
                save_scenario=False,
            )
        )

    # Normal no-fault cases for true negative / false positive measurement
    n_neg = max(4, test_scenarios // 4)
    normal_cases = [
        run_load_flow(
            network_id=network_id,
            load_multiplier=round(float(rng.uniform(0.85, 1.15)), 2),
            save_csv=False,
        )
        for _ in range(n_neg)
    ]

    configs = [
        {
            "key": "baseline_uniform",
            "label": "Baseline + Uniform",
            "method": "baseline_voltage_sag",
            "sensors": base_sensors,
        },
        {
            "key": "proposed_random",
            "label": "Proposed + Random",
            "method": "proposed_impedance_residual",
            "sensors": rand_sensors,
        },
        {
            "key": "proposed_optimized",
            "label": "Proposed + Optimized",
            "method": "proposed_impedance_residual",
            "sensors": opt_sensors,
        },
        {
            "key": "ml_hybrid_optimized",
            "label": "ML Hybrid + Optimized",
            "method": "ml_hybrid",
            "sensors": opt_sensors,
        },
    ]

    labels = ["NO_FAULT", "LG", "LL", "LLG", "LLL"]
    label_idx = {lbl: i for i, lbl in enumerate(labels)}
    cm_matrix = np.zeros((len(labels), len(labels)), dtype=int)

    comparisons: list[dict[str, Any]] = []
    trace_by_idx: dict[int, dict[str, Any]] = {
        i + 1: {"scenario_idx": i + 1} for i in range(len(fault_cases))
    }

    thresh_v = max(0.03, (noise_pct / 100.0) * 2.5 + 0.015)

    for cfg in configs:
        exact_hits = 0
        one_hop_hits = 0
        errors: list[float] = []
        exec_times: list[float] = []
        tp = fp = fn = 0

        for s_idx, scn in enumerate(fault_cases):
            n_obs = build_sensor_observations(scn["normal_snapshot"], cfg["sensors"])
            f_obs = build_sensor_observations(
                scn["fault_snapshot"],
                cfg["sensors"],
                noise_pct=noise_pct,
                rng=rng,
            )
            loc = localize_fault(
                network_id=network_id,
                normal_obs=n_obs,
                fault_obs=f_obs,
                method=cfg["method"],
                voltage_drop_threshold_pu=thresh_v,
                ground_truth=scn["fault_config"],
            )
            exec_times.append(loc["execution_time_ms"])
            errors.append(loc["localization_error_km"])
            if loc["exact_branch_match"]:
                exact_hits += 1
            if loc["hop_error"] <= 1:
                one_hop_hits += 1

            det = loc["detection"]
            if det["fault_detected"]:
                tp += 1
            else:
                fn += 1

            if cfg["key"] == "proposed_optimized":
                trace_by_idx[s_idx + 1]["proposed_error_km"] = loc["localization_error_km"]
                act_lbl = scn["fault_config"]["fault_type"]
                pred_lbl = det["detected_fault_type"] if det["fault_detected"] else "NO_FAULT"
                cm_matrix[label_idx[act_lbl], label_idx[pred_lbl]] += 1
            elif cfg["key"] == "baseline_uniform":
                trace_by_idx[s_idx + 1]["baseline_error_km"] = loc["localization_error_km"]

        for lf in normal_cases:
            n_obs = build_sensor_observations(lf, cfg["sensors"])
            neg_obs = build_sensor_observations(lf, cfg["sensors"], noise_pct=noise_pct, rng=rng)
            det = detect_fault(
                n_obs, neg_obs, voltage_drop_threshold_pu=thresh_v, noise_pct=noise_pct
            )
            if det["fault_detected"]:
                fp += 1
            if cfg["key"] == "proposed_optimized":
                pred_lbl = det["detected_fault_type"] if det["fault_detected"] else "NO_FAULT"
                cm_matrix[label_idx["NO_FAULT"], label_idx[pred_lbl]] += 1

        prec = tp / (tp + fp) if (tp + fp) > 0 else 1.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        loc_acc = (exact_hits / len(fault_cases)) * 100.0
        hop_acc = (one_hop_hits / len(fault_cases)) * 100.0

        comparisons.append(
            {
                "key": cfg["key"],
                "label": cfg["label"],
                "localization_accuracy_pct": round(loc_acc, 2),
                "within_one_hop_pct": round(hop_acc, 2),
                "precision": round(prec, 4),
                "recall": round(rec, 4),
                "f1_score": round(f1, 4),
                "f1_pct": round(f1 * 100.0, 2),
                "mean_abs_error_km": round(float(np.mean(errors)), 4),
                "avg_execution_time_ms": round(float(np.mean(exec_times)), 3),
                "sensor_efficiency": round(loc_acc / max(1, len(cfg["sensors"])), 2),
            }
        )

    prop = next(c for c in comparisons if c["key"] == "proposed_optimized")
    robustness_score = round(
        0.5 * prop["within_one_hop_pct"] + 0.3 * prop["f1_pct"] + 0.2 * prop["localization_accuracy_pct"],
        2,
    )

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "network_id": meta["id"],
        "train_scenarios_count": len(faultable) * 15,
        "test_scenarios_count": len(fault_cases) + len(normal_cases),
        "noise_pct": noise_pct,
        "robustness_score": robustness_score,
        "comparisons": comparisons,
        "confusion_matrix": {
            "labels": labels,
            "matrix": cm_matrix.tolist(),
        },
        "scenario_trace": [trace_by_idx[i + 1] for i in range(len(fault_cases))],
        "execution_time_ms": round(elapsed_ms, 2),
    }
