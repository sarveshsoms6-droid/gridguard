"""Abnormal operating-condition prediction and component-level risk scoring.

Monitors sequential OpenDSS simulation time steps (voltage, current, loading %,
power losses, and ANSI deviations) to score component risk via transparent
rule-based trend metrics enhanced with Scikit-learn IsolationForest anomaly detection.

Note: Identifies elevated abnormal operating risk before failure; does NOT claim
to predict exact physical equipment time-to-failure without historical failure logs.
"""

from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import Any

import numpy as np
from sklearn.ensemble import IsolationForest

from simulation.history_store import record_simulation_run
from simulation.load_flow import run_load_flow
from simulation.network_model import get_network_definition

_PRED_LOCK = threading.RLock()
_STEP_HISTORY: dict[str, list[dict[str, Any]]] = {"ieee33": [], "ieee13": []}
_PREDICTION_RUNS: dict[str, list[dict[str, Any]]] = {"ieee33": [], "ieee13": []}


def _risk_category(score: float) -> str:
    if score >= 75.0:
        return "Critical Risk"
    if score >= 50.0:
        return "High Risk"
    if score >= 25.0:
        return "Medium Risk"
    return "Low Risk"


def _linear_slope(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    x = np.arange(len(values), dtype=float)
    y = np.array(values, dtype=float)
    # Ordinary least squares slope per simulation step
    x_mean = float(np.mean(x))
    y_mean = float(np.mean(y))
    denom = float(np.sum((x - x_mean) ** 2))
    if denom <= 1e-12:
        return 0.0
    return float(np.sum((x - x_mean) * (y - y_mean)) / denom)


def analyze_fault_prediction(
    network_id: str,
    load_profile: list[float] | None = None,
    append_single_multiplier: float | None = None,
    reset_history: bool = False,
) -> dict[str, Any]:
    """Run sequential OpenDSS steps and compute transparent + ML component risk scores."""
    t0 = time.perf_counter()
    meta = get_network_definition(network_id)
    nid = meta["id"]

    with _PRED_LOCK:
        if reset_history:
            _STEP_HISTORY[nid] = []

        steps_to_run: list[float] = []
        if load_profile:
            for mult in load_profile:
                if not (0.3 <= float(mult) <= 2.0):
                    raise ValueError(f"Load multiplier {mult} out of valid range [0.3, 2.0].")
                steps_to_run.append(float(mult))
        elif append_single_multiplier is not None:
            if not (0.3 <= float(append_single_multiplier) <= 2.0):
                raise ValueError("append_single_multiplier must be in [0.3, 2.0].")
            steps_to_run = [float(append_single_multiplier)]
        elif not _STEP_HISTORY.get(nid):
            # Default 6-step sequential load progression from light/nominal to peak stress
            steps_to_run = [0.80, 0.90, 1.00, 1.15, 1.30, 1.45]

        for mult in steps_to_run:
            lf = run_load_flow(network_id=nid, load_multiplier=mult, save_csv=False)
            step_idx = len(_STEP_HISTORY[nid]) + 1
            bus_lookup = {b["bus_id"]: b for b in lf["buses"]}
            br_lookup = {br["branch_id"]: br for br in lf["branches"]}
            _STEP_HISTORY[nid].append(
                {
                    "step": step_idx,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "load_multiplier": round(mult, 3),
                    "total_loss_kw": lf["summary"]["total_loss_kw"],
                    "min_voltage_pu": lf["summary"]["min_bus_voltage_pu"],
                    "network_loading_pct": lf["summary"]["network_loading_pct"],
                    "bus_lookup": bus_lookup,
                    "br_lookup": br_lookup,
                }
            )

        # Keep bounded window of last 24 simulation steps
        if len(_STEP_HISTORY[nid]) > 24:
            _STEP_HISTORY[nid] = _STEP_HISTORY[nid][-24:]

        timeline = list(_STEP_HISTORY[nid])

    # Build per-branch historical feature vectors
    branch_results: list[dict[str, Any]] = []
    ml_feature_rows: list[list[float]] = []

    active_branch_metas = [br for br in meta["branches"] if not br["normally_open"]]

    for br in active_branch_metas:
        bid = br["branch_id"]
        norm_amps = max(1.0, float(br["norm_amps"]))
        history_series = []
        currents = []
        loadings = []
        losses = []
        v_devs = []
        abnormal_steps = 0

        for st in timeline:
            bm = st["br_lookup"].get(bid, {})
            u_bus = st["bus_lookup"].get(br["from_bus"], {})
            v_bus = st["bus_lookup"].get(br["to_bus"], {})

            i_amps = float(bm.get("i_max_amps", 0.0))
            loading = float(bm.get("loading_pct", 0.0))
            loss_kw = float(bm.get("loss_kw", 0.0))
            v_min_ep = min(
                float(u_bus.get("v_min_pu", 1.0) or 1.0),
                float(v_bus.get("v_min_pu", 1.0) or 1.0),
            )
            v_max_ep = max(
                float(u_bus.get("v_max_pu", 1.0) or 1.0),
                float(v_bus.get("v_max_pu", 1.0) or 1.0),
            )
            dev = max(0.0, 0.95 - v_min_ep, v_max_ep - 1.05)

            if loading >= 80.0 or dev > 0.0:
                abnormal_steps += 1

            currents.append(i_amps)
            loadings.append(loading)
            losses.append(loss_kw)
            v_devs.append(dev)
            history_series.append(
                {
                    "step": st["step"],
                    "load_multiplier": st["load_multiplier"],
                    "current_amps": round(i_amps, 2),
                    "loading_pct": round(loading, 2),
                    "loss_kw": round(loss_kw, 3),
                    "endpoint_v_min_pu": round(v_min_ep, 4),
                    "voltage_deviation_pu": round(dev, 4),
                }
            )

        latest_loading = loadings[-1] if loadings else 0.0
        latest_current = currents[-1] if currents else 0.0
        latest_loss = losses[-1] if losses else 0.0
        latest_dev = v_devs[-1] if v_devs else 0.0
        i_slope = _linear_slope(currents)
        loss_slope = _linear_slope(losses)
        repeated_ratio = abnormal_steps / max(1, len(timeline))

        # 1. Excessive loading sub-score (0..38)
        if latest_loading >= 100.0:
            load_pts = 38.0
        elif latest_loading >= 85.0:
            load_pts = 24.0 + (latest_loading - 85.0) / 15.0 * 14.0
        elif latest_loading >= 65.0:
            load_pts = 10.0 + (latest_loading - 65.0) / 20.0 * 14.0
        else:
            load_pts = (latest_loading / 65.0) * 10.0

        # 2. Increasing current slope sub-score (0..22)
        rel_i_slope = max(0.0, i_slope / norm_amps)
        cur_pts = min(22.0, rel_i_slope * 220.0)

        # 3. Increasing power losses sub-score (0..16)
        base_loss = max(0.05, losses[0] if losses else 0.05)
        rel_loss_growth = max(0.0, (latest_loss - base_loss) / base_loss) if len(losses) >= 2 else 0.0
        loss_pts = min(16.0, rel_loss_growth * 12.0 + max(0.0, loss_slope) * 1.5)

        # 4. Repeated voltage deviation sub-score (0..20)
        dev_pts = min(20.0, latest_dev * 180.0 + repeated_ratio * 10.0)

        rule_score = min(96.0, load_pts + cur_pts + loss_pts + dev_pts)

        reasons: list[str] = []
        if latest_loading >= 95.0:
            reasons.append(f"Thermal loading critical at {latest_loading:.1f}% of {br['norm_amps']:.0f} A rating")
        elif latest_loading >= 75.0:
            reasons.append(f"Elevated branch loading at {latest_loading:.1f}% of rated capacity")
        if i_slope > 2.0 and rel_i_slope > 0.015:
            reasons.append(f"Upward current trend (+{i_slope:.1f} A/step)")
        if latest_dev > 0.0:
            reasons.append(
                f"Repeated endpoint voltage violations across {abnormal_steps}/{len(timeline)} steps (max dev {max(v_devs):.4f} pu)"
            )
        if rel_loss_growth > 0.35:
            reasons.append(f"Branch active power loss increased by {rel_loss_growth*100:.0f}% over window")
        if not reasons:
            reasons.append("Operating within thermal and ANSI voltage limits")

        ml_feature_rows.append([latest_loading, rel_i_slope * 100.0, latest_dev * 100.0, rel_loss_growth])
        branch_results.append(
            {
                "component_id": bid,
                "component_type": br["kind"],
                "branch_id": bid,
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "latest_current_amps": round(latest_current, 2),
                "latest_loading_pct": round(latest_loading, 2),
                "latest_loss_kw": round(latest_loss, 3),
                "latest_voltage_deviation_pu": round(latest_dev, 4),
                "current_slope_amps_per_step": round(i_slope, 2),
                "rule_risk_score": round(rule_score, 2),
                "ml_anomaly_flag": False,
                "risk_score": round(rule_score, 2),
                "risk_category": _risk_category(rule_score),
                "reasons": reasons,
                "history": history_series,
            }
        )

    # Optional ML enhancement: Scikit-learn IsolationForest over multi-step component feature matrix
    ml_used = False
    if len(ml_feature_rows) >= 8 and len(timeline) >= 3:
        x_mat = np.array(ml_feature_rows, dtype=float)
        iso = IsolationForest(contamination=0.15, random_state=42)
        preds = iso.fit_predict(x_mat)
        scores_raw = -iso.decision_function(x_mat)  # higher = more anomalous
        ml_used = True
        for b_item, pred, raw_s in zip(branch_results, preds, scores_raw):
            is_anom = bool(pred == -1) and b_item["rule_risk_score"] >= 20.0
            b_item["ml_anomaly_flag"] = is_anom
            ml_boost = min(10.0, max(0.0, float(raw_s) * 20.0)) if is_anom else 0.0
            final_sc = min(100.0, b_item["rule_risk_score"] + ml_boost)
            b_item["risk_score"] = round(final_sc, 2)
            b_item["risk_category"] = _risk_category(final_sc)
            if is_anom:
                b_item["reasons"].append("Statistical outlier flagged by IsolationForest trend detector")

    # Sort by risk score descending and assign inspection priority
    branch_results.sort(key=lambda x: x["risk_score"], reverse=True)
    for idx, b_item in enumerate(branch_results, start=1):
        b_item["inspection_priority"] = idx

    # Bus-level historical measurements and voltage-stress risk scoring
    bus_results: list[dict[str, Any]] = []
    for b_meta in meta["buses"]:
        if b_meta["is_source"]:
            continue
        bid = b_meta["bus_id"]
        b_hist = []
        v_mins = []
        v_devs = []
        viol_steps = 0
        for st in timeline:
            bm = st["bus_lookup"].get(bid, {})
            vm = float(bm.get("v_min_pu", 1.0) or 1.0)
            vx = float(bm.get("v_max_pu", 1.0) or 1.0)
            dev = max(0.0, 0.95 - vm, vx - 1.05)
            if dev > 0.0:
                viol_steps += 1
            v_mins.append(vm)
            v_devs.append(dev)
            b_hist.append(
                {
                    "step": st["step"],
                    "load_multiplier": st["load_multiplier"],
                    "v_min_pu": round(vm, 4),
                    "voltage_deviation_pu": round(dev, 4),
                    "load_kw": round(float(bm.get("load_kw", 0.0)), 2),
                }
            )
        latest_dev = v_devs[-1] if v_devs else 0.0
        v_drop_slope = max(0.0, -_linear_slope(v_mins))
        rep_ratio = viol_steps / max(1, len(timeline))
        b_score = min(
            100.0,
            latest_dev * 550.0 + rep_ratio * 25.0 + v_drop_slope * 350.0,
        )
        b_reasons = []
        if latest_dev > 0.0:
            b_reasons.append(f"Voltage deviation {latest_dev:.4f} pu outside ANSI [0.95, 1.05] pu ({viol_steps}/{len(timeline)} steps)")
        if v_drop_slope > 0.008:
            b_reasons.append(f"Downward voltage trend (-{v_drop_slope:.4f} pu/step)")
        if not b_reasons:
            b_reasons.append("Bus voltage stable within ANSI operating limits")

        bus_results.append(
            {
                "bus_id": bid,
                "latest_v_min_pu": round(v_mins[-1], 4) if v_mins else 1.0,
                "latest_voltage_deviation_pu": round(latest_dev, 4),
                "violation_steps": viol_steps,
                "risk_score": round(b_score, 2),
                "risk_category": _risk_category(b_score),
                "reasons": b_reasons,
                "history": b_hist,
            }
        )
    bus_results.sort(key=lambda x: x["risk_score"], reverse=True)
    for idx, bu in enumerate(bus_results, start=1):
        bu["inspection_priority"] = idx

    # Bus-level summary & risk trend over simulation steps
    risk_trend = []
    for st_idx, st in enumerate(timeline):
        v_viol = sum(
            1
            for b in st["bus_lookup"].values()
            if (not b["is_source"]) and b["violation"] != "NONE"
        )
        avg_step_risk = (
            sum(br["history"][st_idx]["loading_pct"] for br in branch_results)
            / max(1, len(branch_results))
        )
        risk_trend.append(
            {
                "step": st["step"],
                "load_multiplier_pct": round(st["load_multiplier"] * 100.0, 1),
                "total_loss_kw": round(st["total_loss_kw"], 2),
                "min_voltage_pu": round(st["min_voltage_pu"], 4),
                "network_loading_pct": round(st["network_loading_pct"], 2),
                "voltage_violations": v_viol,
                "mean_branch_stress_index": round(avg_step_risk, 2),
            }
        )

    critical_count = sum(1 for b in branch_results if b["risk_category"] == "Critical Risk")
    high_count = sum(1 for b in branch_results if b["risk_category"] == "High Risk")
    med_count = sum(1 for b in branch_results if b["risk_category"] == "Medium Risk")
    low_count = sum(1 for b in branch_results if b["risk_category"] == "Low Risk")

    result = {
        "network_id": nid,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "prediction_scope_note": (
            "Detects abnormal operating trends and pre-fault electrical stress (thermal loading, "
            "current growth, voltage deviations, loss escalation, and IsolationForest anomalies). "
            "Does not claim exact future failure timestamps without historical asset failure logs."
        ),
        "ml_enhancement": "Scikit-learn IsolationForest" if ml_used else "Rule-Based Only",
        "steps_analyzed": len(timeline),
        "summary": {
            "total_components_monitored": len(branch_results),
            "critical_risk_branches": critical_count,
            "high_risk_branches": high_count,
            "medium_risk_branches": med_count,
            "low_risk_branches": low_count,
            "highest_risk_branch": branch_results[0]["branch_id"] if branch_results else None,
            "highest_risk_score": branch_results[0]["risk_score"] if branch_results else 0.0,
        },
        "risk_trend": risk_trend,
        "branches": branch_results,
        "buses": bus_results,
        "execution_time_ms": round((time.perf_counter() - t0) * 1000.0, 2),
    }

    with _PRED_LOCK:
        _PREDICTION_RUNS[nid].insert(
            0,
            {
                "timestamp": result["timestamp"],
                "steps_analyzed": result["steps_analyzed"],
                "summary": result["summary"],
            },
        )
        _PREDICTION_RUNS[nid] = _PREDICTION_RUNS[nid][:25]

    record_simulation_run(
        network_id=nid,
        run_kind="prediction",
        load_multiplier=timeline[-1]["load_multiplier"] if timeline else 1.0,
        prediction_result=result,
        persist=False,
    )
    return result


def get_prediction_history(network_id: str | None = None) -> dict[str, Any]:
    """Return recorded prediction runs and sequential step summaries."""
    with _PRED_LOCK:
        if network_id:
            meta = get_network_definition(network_id)
            nid = meta["id"]
            return {
                "network_id": nid,
                "runs": list(_PREDICTION_RUNS.get(nid, [])),
                "step_count": len(_STEP_HISTORY.get(nid, [])),
            }
        return {
            "runs_by_network": {k: list(v) for k, v in _PREDICTION_RUNS.items()},
            "step_counts": {k: len(v) for k, v in _STEP_HISTORY.items()},
        }
