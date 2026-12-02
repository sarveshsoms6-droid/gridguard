"""Fault localization algorithms: baseline ranking, physics Z-bus residual, and ML hybrid.

All localization algorithms consume strictly sensor measurements and network topology/
impedance models—never ground-truth fault locations.
"""

from __future__ import annotations

import cmath
import math
import time
from typing import Any

import numpy as np
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor

from simulation.network_model import (
    build_networkx_graph,
    compute_fault_point_distance_km,
    get_network_definition,
)

from .fault_detection import detect_fault

# Cache analytical Z_bus matrices and ML hybrid models per (network_id, sorted_sensors)
_ZBUS_CACHE: dict[str, tuple[list[str], np.ndarray]] = {}
_ML_MODEL_CACHE: dict[tuple[str, tuple[str, ...]], dict[str, Any]] = {}


def compute_network_zbus(network_id: str) -> tuple[list[str], np.ndarray]:
    """Compute positive-sequence bus impedance matrix Z_bus = Y_bus^{-1} in Ohms (L-N base)."""
    if network_id in _ZBUS_CACHE:
        return _ZBUS_CACHE[network_id]

    meta = get_network_definition(network_id)
    bus_ids = [b["bus_id"] for b in meta["buses"]]
    bus_idx = {bid: i for i, bid in enumerate(bus_ids)}
    n = len(bus_ids)
    y_bus = np.zeros((n, n), dtype=complex)

    # Shunt source impedance at substation slack bus
    src_bus = meta["source_bus"]
    src_i = bus_idx[src_bus]
    if meta["id"] == "ieee33":
        # 12.66 kV, 1000 MVAsc3, X/R=10 -> Z_src ~ 0.016 + j0.160 ohm
        z_src = complex(0.016, 0.160)
    else:
        # 115 kV sourcebus -> 20000 MVAsc3
        z_src = complex(0.066, 0.660)
    y_bus[src_i, src_i] += 1.0 / z_src

    for br in meta["branches"]:
        if br["normally_open"]:
            continue
        u = bus_idx[br["from_bus"]]
        v = bus_idx[br["to_bus"]]
        r = max(1e-4, float(br["r_total_ohm"]))
        x = max(1e-4, float(br["x_total_ohm"]))
        z = complex(r, x)
        # Scale transformer impedance referenced to 4.16 kV for IEEE 13-bus radial comparison
        if meta["id"] == "ieee13" and br["branch_id"] == "Sub":
            z = complex(0.0346, 0.2769)
        y = 1.0 / z
        y_bus[u, u] += y
        y_bus[v, v] += y
        y_bus[u, v] -= y
        y_bus[v, u] -= y

    # Small shunt regularization for numerical stability on isolated nodes
    for i in range(n):
        y_bus[i, i] += 1e-8

    z_bus = np.linalg.inv(y_bus)
    _ZBUS_CACHE[network_id] = (bus_ids, z_bus)
    return bus_ids, z_bus


def _extract_voltage_sag_vector(
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    sensor_ids: list[str],
) -> tuple[np.ndarray, dict[str, float]]:
    """Build measured complex voltage-deviation magnitude |V_norm - V_fault| (pu) per sensor.

    Using complex phasor difference |V_norm ∠ θ_n - V_fault ∠ θ_f| preserves linear
    proportionality to |Z_{m,x} * I_f| even under angle shifts (LL faults, inductive Z_f).
    """
    norm_buses = normal_obs.get("bus_measurements", {})
    fault_buses = fault_obs.get("bus_measurements", {})
    vec = []
    sag_map: dict[str, float] = {}

    for bid in sensor_ids:
        n_bus = norm_buses.get(bid)
        f_bus = fault_buses.get(bid)
        if not n_bus or not f_bus:
            vec.append(0.0)
            continue
        deltas = []
        for ph in ("A", "B", "C"):
            vn = n_bus["v_pu_phases"].get(ph)
            vf = f_bus["v_pu_phases"].get(ph)
            if vn is not None and vf is not None:
                ang_n = math.radians(float(n_bus["v_angle_deg_phases"].get(ph) or 0.0))
                ang_f = math.radians(float(f_bus["v_angle_deg_phases"].get(ph) or 0.0))
                dv = abs(cmath.rect(float(vn), ang_n) - cmath.rect(float(vf), ang_f))
                deltas.append(dv)
        d = max(deltas) if deltas else 0.0
        vec.append(d)
        sag_map[bid] = d

    return np.array(vec, dtype=float), sag_map


def _branch_path_features(network_id: str) -> dict[str, Any]:
    """Precompute tree ancestors and upstream/downstream relationships from source bus."""
    meta = get_network_definition(network_id)
    g = build_networkx_graph(network_id)
    src = meta["source_bus"]

    paths: dict[str, list[str]] = {}
    for bus in meta["buses"]:
        bid = bus["bus_id"]
        try:
            paths[bid] = nx_path(g, src, bid)
        except Exception:
            paths[bid] = [bid]

    return {"paths": paths, "source": src}


def nx_path(g: Any, src: str, dst: str) -> list[str]:
    import networkx as nx

    return list(nx.shortest_path(g, src, dst))


def _current_path_consistency_penalty(
    branch_meta: dict[str, Any],
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    paths: dict[str, list[str]],
) -> float:
    """Check whether observed branch current surges align with a fault on `branch_meta`."""
    fault_target_bus = branch_meta["to_bus"]
    fault_path_nodes = set(paths.get(fault_target_bus, []))

    norm_br = normal_obs.get("branch_measurements", {})
    fault_br = fault_obs.get("branch_measurements", {})
    if not fault_br:
        return 0.0

    penalties = []
    for br_id, f_br in fault_br.items():
        n_br = norm_br.get(br_id)
        if not n_br:
            continue
        di = float(f_br["i_max_amps"]) - float(n_br["i_max_amps"])
        in_val = max(float(n_br["i_max_amps"]), 10.0)
        is_surge = di > max(25.0, 0.35 * in_val)

        # A branch is on the fault current path iff both its endpoints lie on path(src -> fault_to)
        on_fault_path = (
            f_br["from_bus"] in fault_path_nodes and f_br["to_bus"] in fault_path_nodes
        )
        if is_surge and not on_fault_path:
            penalties.append(1.0)
        elif (not is_surge) and on_fault_path and di < 5.0:
            penalties.append(0.45)
        else:
            penalties.append(0.0)

    return float(sum(penalties) / len(penalties)) if penalties else 0.0


def _localize_baseline_voltage_sag(
    meta: dict[str, Any],
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    faultable_branches: list[dict[str, Any]],
) -> dict[str, Any]:
    """Transparent baseline: pick branch adjacent to max-sag sensor bus & midpoint alpha=0.5."""
    available_sensors = fault_obs.get("sensor_buses_available", [])
    _, sag_map = _extract_voltage_sag_vector(normal_obs, fault_obs, available_sensors)
    tree = _branch_path_features(meta["id"])
    paths = tree["paths"]

    if not sag_map:
        first_br = faultable_branches[0]
        return {
            "estimated_branch_id": first_br["branch_id"],
            "estimated_alpha": 0.5,
            "top_candidates": [
                {
                    "branch_id": first_br["branch_id"],
                    "from_bus": first_br["from_bus"],
                    "to_bus": first_br["to_bus"],
                    "estimated_alpha": 0.5,
                    "score": 0.0,
                }
            ],
        }

    # Rank sensors by voltage sag
    ranked_sensors = sorted(sag_map.items(), key=lambda kv: kv[1], reverse=True)
    max_bus, max_sag = ranked_sensors[0]

    candidates = []
    for br in faultable_branches:
        # Distance in hops between max-sag bus and branch endpoints
        path_to_br = paths.get(br["to_bus"], [])
        if max_bus in (br["from_bus"], br["to_bus"]):
            score = 1.0
        elif max_bus in path_to_br:
            # Downstream of max_bus
            hop_dist = len(path_to_br) - 1 - path_to_br.index(max_bus)
            score = 0.85 / (1.0 + 0.35 * hop_dist)
        else:
            path_max = set(paths.get(max_bus, []))
            overlap = len(path_max.intersection(path_to_br))
            score = 0.5 * (overlap / max(1, len(path_to_br)))

        # Penalize branches whose current path contradicts measured surges
        cur_pen = _current_path_consistency_penalty(br, normal_obs, fault_obs, paths)
        final_score = max(0.0, score - 0.35 * cur_pen)
        candidates.append(
            {
                "branch_id": br["branch_id"],
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "estimated_alpha": 0.5,
                "score": round(final_score, 4),
            }
        )

    candidates.sort(key=lambda c: c["score"], reverse=True)
    best = candidates[0]
    return {
        "estimated_branch_id": best["branch_id"],
        "estimated_alpha": 0.5,
        "top_candidates": candidates[:5],
    }


def _localize_zbus_signature(
    meta: dict[str, Any],
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    faultable_branches: list[dict[str, Any]],
) -> dict[str, Any]:
    """Physics-based Z-bus voltage-sag signature matching + branch current residual + alpha refinement."""
    network_id = meta["id"]
    bus_ids, z_bus = compute_network_zbus(network_id)
    bus_idx = {bid: i for i, bid in enumerate(bus_ids)}

    available_sensors = fault_obs.get("sensor_buses_available", [])
    if not available_sensors:
        first_br = faultable_branches[0]
        return {
            "estimated_branch_id": first_br["branch_id"],
            "estimated_alpha": 0.5,
            "top_candidates": [
                {
                    "branch_id": first_br["branch_id"],
                    "from_bus": first_br["from_bus"],
                    "to_bus": first_br["to_bus"],
                    "estimated_alpha": 0.5,
                    "score": 0.0,
                }
            ],
        }

    v_meas, _ = _extract_voltage_sag_vector(normal_obs, fault_obs, available_sensors)
    meas_norm = float(np.linalg.norm(v_meas))
    v_meas_hat = v_meas / meas_norm if meas_norm > 1e-9 else v_meas

    sensor_indices = [bus_idx[s] for s in available_sensors if s in bus_idx]
    tree = _branch_path_features(network_id)
    paths = tree["paths"]

    alpha_grid = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]
    candidates = []

    for br in faultable_branches:
        u_idx = bus_idx[br["from_bus"]]
        v_idx = bus_idx[br["to_bus"]]
        cur_pen = _current_path_consistency_penalty(br, normal_obs, fault_obs, paths)

        best_loss = float("inf")
        best_alpha = 0.5

        for a in alpha_grid:
            # Interpolated transfer impedance vector to sensor nodes
            z_col = (1.0 - a) * z_bus[sensor_indices, u_idx] + a * z_bus[sensor_indices, v_idx]
            pred_mag = np.abs(z_col)
            p_norm = float(np.linalg.norm(pred_mag))
            pred_hat = pred_mag / p_norm if p_norm > 1e-9 else pred_mag

            # Cosine/L2 normalized signature error (independent of unknown Rf)
            v_err = float(np.linalg.norm(v_meas_hat - pred_hat)) ** 2
            total_loss = v_err + 0.45 * cur_pen
            if total_loss < best_loss:
                best_loss = total_loss
                best_alpha = a

        # Continuous local refinement around best_alpha on top candidates
        lo = max(0.05, best_alpha - 0.15)
        hi = min(0.95, best_alpha + 0.15)
        fine_alphas = np.linspace(lo, hi, 19)
        for a in fine_alphas:
            z_col = (1.0 - a) * z_bus[sensor_indices, u_idx] + a * z_bus[sensor_indices, v_idx]
            pred_mag = np.abs(z_col)
            p_norm = float(np.linalg.norm(pred_mag))
            pred_hat = pred_mag / p_norm if p_norm > 1e-9 else pred_mag
            v_err = float(np.linalg.norm(v_meas_hat - pred_hat)) ** 2
            total_loss = v_err + 0.45 * cur_pen
            if total_loss < best_loss:
                best_loss = total_loss
                best_alpha = float(a)

        score = math.exp(-2.5 * best_loss)
        candidates.append(
            {
                "branch_id": br["branch_id"],
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "estimated_alpha": round(best_alpha, 3),
                "score": round(score, 4),
                "_loss": best_loss,
            }
        )

    candidates.sort(key=lambda c: c["_loss"])
    best = candidates[0]
    top_clean = [
        {k: v for k, v in c.items() if k != "_loss"} for c in candidates[:5]
    ]
    return {
        "estimated_branch_id": best["branch_id"],
        "estimated_alpha": best["estimated_alpha"],
        "top_candidates": top_clean,
    }


def _train_ml_hybrid_model(
    network_id: str,
    sensor_buses: list[str],
) -> dict[str, Any]:
    """Train RandomForest branch classifier + alpha regressor on Z-bus voltage signatures
    AND analytical branch-current path indicators (disjoint from OpenDSS test suite)."""
    key = (network_id, tuple(sorted(sensor_buses)))
    if key in _ML_MODEL_CACHE:
        return _ML_MODEL_CACHE[key]

    meta = get_network_definition(network_id)
    faultable = [b for b in meta["branches"] if b.get("faultable", False)]
    bus_ids, z_bus = compute_network_zbus(network_id)
    bus_idx = {bid: i for i, bid in enumerate(bus_ids)}
    sensor_list = [s for s in sorted(sensor_buses) if s in bus_idx]
    sensor_indices = [bus_idx[s] for s in sensor_list]
    sensor_set = set(sensor_list)

    tree = _branch_path_features(network_id)
    paths = tree["paths"]
    monitored_branches = [
        br for br in meta["branches"]
        if br["from_bus"] in sensor_set or br["to_bus"] in sensor_set
    ]

    rng = np.random.default_rng(1337)
    x_rows: list[list[float]] = []
    y_branch: list[str] = []
    y_alpha: list[float] = []

    for br in faultable:
        u_idx = bus_idx[br["from_bus"]]
        v_idx = bus_idx[br["to_bus"]]
        fault_path = set(paths.get(br["to_bus"], []))
        cur_flags = np.array(
            [
                1.0 if (mb["from_bus"] in fault_path and mb["to_bus"] in fault_path) else 0.0
                for mb in monitored_branches
            ],
            dtype=float,
        )
        for a in (0.15, 0.35, 0.5, 0.65, 0.85):
            z_col = (1.0 - a) * z_bus[sensor_indices, u_idx] + a * z_bus[sensor_indices, v_idx]
            mag = np.abs(z_col)
            norm = float(np.linalg.norm(mag))
            base_sig = mag / norm if norm > 1e-9 else mag
            for noise_lvl in (0.0, 0.015, 0.03):
                noisy_v = np.clip(base_sig + rng.normal(0.0, noise_lvl, size=len(base_sig)), 0.0, 2.0)
                n_norm = float(np.linalg.norm(noisy_v))
                v_feat = noisy_v / n_norm if n_norm > 1e-9 else noisy_v
                noisy_c = np.clip(cur_flags + rng.normal(0.0, noise_lvl * 2.0, size=len(cur_flags)), 0.0, 1.0)
                x_rows.append(np.concatenate([v_feat, noisy_c]).tolist())
                y_branch.append(br["branch_id"])
                y_alpha.append(a)

    x_arr = np.array(x_rows, dtype=float)
    clf = RandomForestClassifier(n_estimators=100, random_state=1337)
    clf.fit(x_arr, y_branch)
    reg = RandomForestRegressor(n_estimators=60, random_state=1337)
    reg.fit(x_arr, y_alpha)

    bundle = {
        "clf": clf,
        "reg": reg,
        "sensor_list": sensor_list,
        "monitored_branches": [mb["branch_id"] for mb in monitored_branches],
    }
    _ML_MODEL_CACHE[key] = bundle
    return bundle


def _localize_ml_hybrid(
    meta: dict[str, Any],
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    faultable_branches: list[dict[str, Any]],
) -> dict[str, Any]:
    """Hybrid ML + Z-Bus Localization combining RandomForest probabilities with physics scores."""
    zbus_res = _localize_zbus_signature(meta, normal_obs, fault_obs, faultable_branches)
    configured = fault_obs.get("sensor_buses_configured", [])
    bundle = _train_ml_hybrid_model(meta["id"], configured)
    sensor_list = bundle["sensor_list"]

    if not sensor_list:
        return zbus_res

    v_meas, _ = _extract_voltage_sag_vector(normal_obs, fault_obs, sensor_list)
    v_norm = float(np.linalg.norm(v_meas))
    if v_norm <= 1e-9:
        return zbus_res
    v_feat = v_meas / v_norm

    norm_br = normal_obs.get("branch_measurements", {})
    fault_br = fault_obs.get("branch_measurements", {})
    c_flags = []
    for mb_id in bundle["monitored_branches"]:
        n_b = norm_br.get(mb_id)
        f_b = fault_br.get(mb_id)
        if not n_b or not f_b:
            c_flags.append(0.0)
        else:
            di = float(f_b["i_max_amps"]) - float(n_b["i_max_amps"])
            in_val = max(float(n_b["i_max_amps"]), 10.0)
            c_flags.append(1.0 if di > max(25.0, 0.35 * in_val) else 0.0)

    feat = np.concatenate([v_feat, np.array(c_flags, dtype=float)]).reshape(1, -1)

    probs = bundle["clf"].predict_proba(feat)[0]
    classes = list(bundle["clf"].classes_)
    prob_map = {cls: float(p) for cls, p in zip(classes, probs)}
    pred_alpha = float(np.clip(bundle["reg"].predict(feat)[0], 0.05, 0.95))

    br_meta_map = {b["branch_id"]: b for b in faultable_branches}
    z_score_map = {c["branch_id"]: c for c in zbus_res["top_candidates"]}

    blended = []
    for br_id, br in br_meta_map.items():
        ml_p = prob_map.get(br_id, 0.0)
        z_cand = z_score_map.get(br_id)
        z_sc = z_cand["score"] if z_cand else 0.1
        est_a = (
            0.65 * z_cand["estimated_alpha"] + 0.35 * pred_alpha
            if z_cand
            else pred_alpha
        )
        comb = 0.65 * z_sc + 0.35 * ml_p
        blended.append(
            {
                "branch_id": br_id,
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "estimated_alpha": round(est_a, 3),
                "score": round(comb, 4),
            }
        )

    blended.sort(key=lambda c: c["score"], reverse=True)
    best = blended[0]
    return {
        "estimated_branch_id": best["branch_id"],
        "estimated_alpha": best["estimated_alpha"],
        "top_candidates": blended[:5],
    }


def localize_fault(
    network_id: str,
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    method: str = "proposed_impedance_residual",
    voltage_drop_threshold_pu: float = 0.03,
    ground_truth: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run fault detection + localization strictly from sensor observations.

    `ground_truth` (optional) is used ONLY AFTER estimation to compute validation error metrics.
    """
    t0 = time.perf_counter()
    meta = get_network_definition(network_id)
    faultable = [b for b in meta["branches"] if b.get("faultable", False)]

    detection = detect_fault(
        normal_obs=normal_obs,
        fault_obs=fault_obs,
        voltage_drop_threshold_pu=voltage_drop_threshold_pu,
        noise_pct=float(fault_obs.get("noise_pct", 0.0)),
    )

    m = (method or "proposed_impedance_residual").strip().lower()
    if m == "baseline_voltage_sag":
        loc = _localize_baseline_voltage_sag(meta, normal_obs, fault_obs, faultable)
    elif m == "proposed_impedance_residual":
        loc = _localize_zbus_signature(meta, normal_obs, fault_obs, faultable)
    elif m == "ml_hybrid":
        loc = _localize_ml_hybrid(meta, normal_obs, fault_obs, faultable)
    else:
        raise ValueError(
            f"Unknown localization method '{method}'. Choose from "
            "['proposed_impedance_residual', 'baseline_voltage_sag', 'ml_hybrid']."
        )

    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    result: dict[str, Any] = {
        "network_id": meta["id"],
        "method": m,
        "detection": detection,
        "estimated_branch_id": loc["estimated_branch_id"],
        "estimated_alpha": loc["estimated_alpha"],
        "top_candidates": loc["top_candidates"],
        "execution_time_ms": round(elapsed_ms, 3),
    }

    if ground_truth:
        act_br = ground_truth["branch_id"]
        act_alpha = float(ground_truth["alpha"])
        err_km, hop_err = compute_fault_point_distance_km(
            network_id=meta["id"],
            branch_a=act_br,
            alpha_a=act_alpha,
            branch_b=loc["estimated_branch_id"],
            alpha_b=float(loc["estimated_alpha"]),
        )
        result["actual_branch_id"] = act_br
        result["actual_alpha"] = act_alpha
        result["localization_error_km"] = err_km
        result["hop_error"] = hop_err
        result["exact_branch_match"] = loc["estimated_branch_id"] == act_br

    return result
