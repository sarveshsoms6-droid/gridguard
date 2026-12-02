"""Optimal sensor placement module using fault observability and signature separability.

Uses Greedy Forward Selection followed by 1-Swap Local Search (and exhaustive
verification only when the combinatorial search space is small enough to check).
Evaluates optimized, uniform-baseline, and random placements on real OpenDSS faults.
"""

from __future__ import annotations

import itertools
import math
import time
from typing import Any

import numpy as np

from simulation.fault_generator import build_sensor_observations, simulate_fault_scenario
from simulation.network_model import build_networkx_graph, get_network_definition

from .fault_localization import _branch_path_features, compute_network_zbus, localize_fault


def _precompute_branch_signatures(network_id: str) -> dict[str, Any]:
    """Compute per-branch nodal voltage sag vectors (pu at Rf=10 ohm ref) and branch-path masks."""
    meta = get_network_definition(network_id)
    bus_ids, z_bus = compute_network_zbus(network_id)
    bus_idx = {bid: i for i, bid in enumerate(bus_ids)}
    faultable = [b for b in meta["branches"] if b.get("faultable", False)]
    tree = _branch_path_features(network_id)
    paths = tree["paths"]

    v_base_ln = float(meta["base_kv_ln"]) * 1000.0
    # Reference fault impedance 10 ohms to reflect moderate-impedance fault observability
    z_ref = 10.0

    bus_phases_map = {b["bus_id"]: set(b["phases"]) for b in meta["buses"]}
    branch_sag_mat = np.zeros((len(faultable), len(bus_ids)), dtype=float)
    branch_path_sets: list[set[str]] = []

    for r_idx, br in enumerate(faultable):
        u_i = bus_idx[br["from_bus"]]
        v_i = bus_idx[br["to_bus"]]
        br_phases = set(br["phases"])
        # Midpoint driving-point impedance + transfer impedance
        z_mid = 0.5 * (z_bus[:, u_i] + z_bus[:, v_i])
        z_kk = 0.5 * (z_bus[u_i, u_i] + z_bus[v_i, v_i])
        # Estimated voltage sag pu across all buses for a fault on branch br at Rf=10 ohm
        # Note: in pu, |ΔV_m| ≈ |Z_{m,x}| / |Z_{x,x} + Z_ref|
        denom = max(0.1, abs(z_kk + z_ref))
        # Adjust reference scale for 4.16 kV vs 12.66 kV
        if meta["id"] == "ieee13":
            denom = max(0.1, abs(z_kk + 3.5))
        sags = np.abs(z_mid) / denom
        # Weight by shared phase observability (1-phase lateral cannot see faults on other phases)
        for c_idx, bid in enumerate(bus_ids):
            shared = len(bus_phases_map.get(bid, set()) & br_phases)
            phase_factor = shared / max(1, len(br_phases))
            sags[c_idx] *= phase_factor
        branch_sag_mat[r_idx, :] = sags
        branch_path_sets.append(set(paths.get(br["to_bus"], [])))

    # Precompute for each faultable branch the set of branches on path(src -> fault_to)
    fault_path_branch_ids: list[set[str]] = []
    all_branches = meta["branches"]
    for br in faultable:
        p_nodes = set(paths.get(br["to_bus"], []))
        on_path = {
            mb["branch_id"]
            for mb in all_branches
            if mb["from_bus"] in p_nodes and mb["to_bus"] in p_nodes
        }
        fault_path_branch_ids.append(on_path)

    return {
        "meta": meta,
        "bus_ids": bus_ids,
        "bus_idx": bus_idx,
        "faultable": faultable,
        "all_branches": all_branches,
        "branch_sag_mat": branch_sag_mat,
        "branch_path_sets": branch_path_sets,
        "fault_path_branch_ids": fault_path_branch_ids,
        "v_base_ln": v_base_ln,
    }


def _score_sensor_subset(
    sensor_buses: list[str],
    precomp: dict[str, Any],
) -> tuple[float, float, float]:
    """Return (composite_score, observability_coverage_pct, separability_pct) for sensor_buses."""
    bus_idx = precomp["bus_idx"]
    valid_indices = [bus_idx[b] for b in sensor_buses if b in bus_idx]
    if not valid_indices:
        return 0.0, 0.0, 0.0

    sag_sub = precomp["branch_sag_mat"][:, valid_indices]  # (B, K)
    n_branches = sag_sub.shape[0]
    sensor_set = set(sensor_buses)

    # 1. Observability coverage: max sag observed across sensors >= 0.035 pu
    observable = np.max(sag_sub, axis=1) >= 0.035
    coverage = float(np.mean(observable)) * 100.0

    # 2. Construct normalized signature vector per branch:
    #    [normalized voltage sag | sensor downstream/path flag | incident branch current surge flags]
    norms = np.linalg.norm(sag_sub, axis=1, keepdims=True)
    safe_norms = np.where(norms > 1e-9, norms, 1.0)
    sag_hat = sag_sub / safe_norms

    path_feats = np.zeros((n_branches, len(valid_indices)), dtype=float)
    for b_i, p_set in enumerate(precomp["branch_path_sets"]):
        for k_i, s_bus in enumerate(sensor_buses):
            if s_bus in p_set:
                path_feats[b_i, k_i] = 0.5

    # Monitored branches incident to at least one sensor bus
    monitored_br = [
        mb["branch_id"]
        for mb in precomp["all_branches"]
        if mb["from_bus"] in sensor_set or mb["to_bus"] in sensor_set
    ]
    if monitored_br:
        cur_feats = np.zeros((n_branches, len(monitored_br)), dtype=float)
        for b_i, fp_set in enumerate(precomp["fault_path_branch_ids"]):
            for m_i, mb_id in enumerate(monitored_br):
                if mb_id in fp_set:
                    cur_feats[b_i, m_i] = 0.45
        sigs = np.hstack([sag_hat, path_feats, cur_feats])
    else:
        sigs = np.hstack([sag_hat, path_feats])

    sig_norms = np.linalg.norm(sigs, axis=1, keepdims=True)
    sigs = sigs / np.where(sig_norms > 1e-9, sig_norms, 1.0)

    # Pairwise Euclidean distances between branch signatures
    diff = sigs[:, None, :] - sigs[None, :, :]
    dist_mat = np.linalg.norm(diff, axis=2)
    np.fill_diagonal(dist_mat, np.inf)
    nearest_dist = np.min(dist_mat, axis=1)

    separable = nearest_dist >= 0.06
    separability = float(np.mean(separable)) * 100.0
    mean_margin = float(np.mean(np.minimum(nearest_dist, 0.6)) / 0.6) * 100.0

    composite = 0.35 * coverage + 0.45 * separability + 0.20 * mean_margin
    return composite, coverage, separability


def _evaluate_placement_on_opendss(
    network_id: str,
    sensor_buses: list[str],
    eval_scenarios: list[dict[str, Any]],
    precomp: dict[str, Any],
) -> dict[str, float]:
    """Evaluate a sensor placement on pre-solved OpenDSS fault scenarios."""
    _, cov_pct, sep_pct = _score_sensor_subset(sensor_buses, precomp)
    correct = 0
    within_one_hop = 0
    errors: list[float] = []

    for scn in eval_scenarios:
        n_obs = build_sensor_observations(scn["normal_snapshot"], sensor_buses)
        f_obs = build_sensor_observations(scn["fault_snapshot"], sensor_buses)
        loc = localize_fault(
            network_id=network_id,
            normal_obs=n_obs,
            fault_obs=f_obs,
            method="proposed_impedance_residual",
            ground_truth=scn["fault_config"],
        )
        if loc["exact_branch_match"]:
            correct += 1
        if loc["hop_error"] <= 1:
            within_one_hop += 1
        errors.append(loc["localization_error_km"])

    n = max(1, len(eval_scenarios))
    return {
        "coverage_pct": round(cov_pct, 2),
        "separability_pct": round(sep_pct, 2),
        "localization_accuracy_pct": round((correct / n) * 100.0, 2),
        "within_one_hop_pct": round((within_one_hop / n) * 100.0, 2),
        "mean_error_km": round(float(np.mean(errors)), 4),
    }


def optimize_sensor_placement(
    network_id: str,
    num_sensors: int,
    candidate_buses: list[str] | None = None,
    cost_per_sensor: float | None = None,
    seed: int = 42,
) -> dict[str, Any]:
    """Optimize sensor bus locations and compare against baseline & random placements."""
    t0 = time.perf_counter()
    precomp = _precompute_branch_signatures(network_id)
    meta = precomp["meta"]
    all_non_source = [b["bus_id"] for b in meta["buses"] if not b["is_source"]]

    candidates = (
        [str(b) for b in candidate_buses if str(b) in precomp["bus_idx"]]
        if candidate_buses
        else all_non_source
    )
    # Deduplicate preserving order
    seen: set[str] = set()
    candidates = [b for b in candidates if not (b in seen or seen.add(b))]

    if num_sensors < 1:
        raise ValueError("num_sensors must be at least 1.")
    if len(candidates) < num_sensors:
        raise ValueError(
            f"Requested {num_sensors} sensors, but only {len(candidates)} valid candidate buses provided."
        )

    n_cand = len(candidates)
    comb_count = math.comb(n_cand, num_sensors)
    optimality_note = ""

    if comb_count <= 400:
        # Exact exhaustive enumeration feasible -> proven global optimum on objective F(S)
        best_subset: list[str] = list(candidates[:num_sensors])
        best_score = -1.0
        for combo in itertools.combinations(candidates, num_sensors):
            sc, _, _ = _score_sensor_subset(list(combo), precomp)
            if sc > best_score:
                best_score = sc
                best_subset = list(combo)
        recommended = best_subset
        optimality_note = (
            f"Exact global optimum on the observability/separability objective verified via "
            f"exhaustive enumeration ({comb_count} combinations)."
        )
    else:
        # 1. Greedy Forward Selection
        chosen: list[str] = []
        remaining = list(candidates)
        for _ in range(num_sensors):
            best_c = remaining[0]
            best_sc = -1.0
            for c in remaining:
                sc, _, _ = _score_sensor_subset(chosen + [c], precomp)
                if sc > best_sc:
                    best_sc = sc
                    best_c = c
            chosen.append(best_c)
            remaining.remove(best_c)

        # 2. 1-Swap Local Search Refinement
        cur_score, _, _ = _score_sensor_subset(chosen, precomp)
        improved = True
        passes = 0
        while improved and passes < 5:
            improved = False
            passes += 1
            for i in range(len(chosen)):
                for cand in list(candidates):
                    if cand in chosen:
                        continue
                    trial = list(chosen)
                    trial[i] = cand
                    sc, _, _ = _score_sensor_subset(trial, precomp)
                    if sc > cur_score + 1e-6:
                        chosen = trial
                        cur_score = sc
                        improved = True
                        break
                if improved:
                    break

        recommended = chosen
        optimality_note = (
            f"Computed via Greedy Forward Selection + 1-Swap Local Search over {comb_count:,} "
            "possible combinations. Global optimality is not mathematically claimed for large combinatorial spaces."
        )

    # Simple Baseline: uniform hop-index spacing across BFS-ordered candidates
    g = build_networkx_graph(network_id)
    import networkx as nx

    bfs_order = [
        n for n in nx.bfs_tree(g, meta["source_bus"]).nodes() if n in set(candidates)
    ]
    if len(bfs_order) < num_sensors:
        bfs_order = list(candidates)
    step = len(bfs_order) / num_sensors
    baseline_uniform = [
        bfs_order[min(len(bfs_order) - 1, int((i + 0.5) * step))]
        for i in range(num_sensors)
    ]
    # Ensure uniqueness in baseline
    if len(set(baseline_uniform)) < num_sensors:
        uniq = list(dict.fromkeys(baseline_uniform))
        for b in bfs_order:
            if b not in uniq:
                uniq.append(b)
            if len(uniq) == num_sensors:
                break
        baseline_uniform = uniq

    # Generate representative OpenDSS fault scenarios across feeder zones for real evaluation
    faultable = precomp["faultable"]
    sample_indices = np.linspace(0, len(faultable) - 1, min(8, len(faultable)), dtype=int)
    fault_types_cycle = ["LG", "LL", "LLG", "LLL"]
    eval_scenarios: list[dict[str, Any]] = []
    for k_idx, br_idx in enumerate(sample_indices):
        br = faultable[int(br_idx)]
        ft = fault_types_cycle[k_idx % len(fault_types_cycle)]
        if len(br["phases"]) < 2:
            ft = "LG"
        elif len(br["phases"]) < 3 and ft == "LLL":
            ft = "LLG"
        eval_scenarios.append(
            simulate_fault_scenario(
                network_id=network_id,
                branch_id=br["branch_id"],
                fault_type=ft,
                alpha=0.45,
                fault_resistance_ohm=1.5,
                fault_reactance_ohm=0.2,
                save_scenario=False,
            )
        )

    opt_metrics = _evaluate_placement_on_opendss(network_id, recommended, eval_scenarios, precomp)
    base_metrics = _evaluate_placement_on_opendss(
        network_id, baseline_uniform, eval_scenarios, precomp
    )

    # Random Placement Average over 5 reproducible trials
    rng = np.random.default_rng(seed)
    rand_evals = []
    for _ in range(5):
        r_set = [str(x) for x in rng.choice(candidates, size=num_sensors, replace=False)]
        rand_evals.append(
            _evaluate_placement_on_opendss(network_id, r_set, eval_scenarios, precomp)
        )
    random_mean = {
        k: round(float(np.mean([e[k] for e in rand_evals])), 2 if k != "mean_error_km" else 4)
        for k in opt_metrics
    }

    est_cost = (
        round(float(cost_per_sensor) * num_sensors, 2)
        if cost_per_sensor is not None and cost_per_sensor > 0
        else None
    )

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "network_id": meta["id"],
        "num_sensors": num_sensors,
        "recommended_buses": recommended,
        "baseline_buses": baseline_uniform,
        "optimized": opt_metrics,
        "baseline_uniform": base_metrics,
        "random_mean": random_mean,
        "cost_per_sensor": cost_per_sensor if est_cost is not None else None,
        "estimated_total_cost": est_cost,
        "optimality_note": optimality_note,
        "evaluation_scenarios_count": len(eval_scenarios),
        "execution_time_ms": round(elapsed_ms, 2),
    }
