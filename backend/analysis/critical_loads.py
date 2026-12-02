"""Critical load impact analysis and priority-based restoration ranking.

Uses configurable demonstration facility labels mapped onto IEEE feeder buses.
Restoration status is strictly governed by actual OpenDSS connectivity and
electrical operating constraints—never granted solely due to high load priority.
"""

from __future__ import annotations

import threading
import time
from typing import Any

import networkx as nx

from simulation.history_store import get_latest_simulation_for_network, record_simulation_run
from simulation.load_flow import run_load_flow
from simulation.network_model import build_networkx_graph, get_network_definition

from .network_reconfiguration import evaluate_network_reconfiguration

VALID_CATEGORIES = ("Critical", "High Priority", "Normal")
_CATEGORY_WEIGHT = {"Critical": 3, "High Priority": 2, "Normal": 1}

_DEFAULT_DEMO_LABELS: dict[str, dict[str, tuple[str, str]]] = {
    "ieee33": {
        "7": ("Critical", "Demo: Metro General Hospital"),
        "14": ("Critical", "Demo: Emergency Dispatch & Trauma Hub"),
        "32": ("Critical", "Demo: Regional Medical Center"),
        "8": ("High Priority", "Demo: Rapid Transit Substation"),
        "24": ("High Priority", "Demo: Municipal Water Treatment Plant"),
        "25": ("High Priority", "Demo: Cold-Chain Logistics Facility"),
        "30": ("High Priority", "Demo: Heavy Industrial Park"),
    },
    "ieee13": {
        "671": ("Critical", "Demo: District Hospital Complex"),
        "634": ("High Priority", "Demo: Precision Manufacturing Plant"),
        "675": ("High Priority", "Demo: Potable Water Pumping Station"),
        "611": ("Critical", "Demo: Fire & EMS Command Station"),
    },
}

_CONFIG_LOCK = threading.RLock()
_USER_CATEGORY_OVERRIDES: dict[str, dict[str, str]] = {"ieee33": {}, "ieee13": {}}
_USER_LABEL_OVERRIDES: dict[str, dict[str, str]] = {"ieee33": {}, "ieee13": {}}


def get_load_catalog_for_network(network_id: str) -> list[dict[str, Any]]:
    """Return all network loads with their current configurable categories & demo labels."""
    meta = get_network_definition(network_id)
    nid = meta["id"]
    lf = run_load_flow(nid, load_multiplier=1.0, save_csv=False)
    defaults = _DEFAULT_DEMO_LABELS.get(nid, {})

    with _CONFIG_LOCK:
        cat_ov = _USER_CATEGORY_OVERRIDES.get(nid, {})
        lbl_ov = _USER_LABEL_OVERRIDES.get(nid, {})

    catalog = []
    for b in lf["buses"]:
        if b["is_source"] or b["load_kw"] <= 0:
            continue
        bid = b["bus_id"]
        load_id = f"LD_{bid}"
        def_cat, def_lbl = defaults.get(bid, ("Normal", f"Demo: Commercial/Residential Zone {bid}"))
        category = cat_ov.get(load_id, cat_ov.get(bid, def_cat))
        label = lbl_ov.get(load_id, lbl_ov.get(bid, def_lbl))
        catalog.append(
            {
                "load_id": load_id,
                "bus_id": bid,
                "category": category,
                "facility_label": label,
                "nominal_kw": round(b["load_kw"], 2),
                "nominal_kvar": round(b["load_kvar"], 2),
                "is_demo_label": True,
            }
        )
    return catalog


def update_load_priorities(
    network_id: str,
    category_overrides: dict[str, str],
    label_overrides: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Persist user-edited load priority categories for `network_id` and return updated catalog."""
    meta = get_network_definition(network_id)
    nid = meta["id"]
    for load_key, cat in category_overrides.items():
        if cat not in VALID_CATEGORIES:
            raise ValueError(
                f"Invalid load category '{cat}' for '{load_key}'. Expected one of {VALID_CATEGORIES}."
            )

    with _CONFIG_LOCK:
        _USER_CATEGORY_OVERRIDES.setdefault(nid, {}).update(category_overrides)
        if label_overrides:
            _USER_LABEL_OVERRIDES.setdefault(nid, {}).update(label_overrides)

    return get_load_catalog_for_network(nid)


def analyze_critical_loads(
    network_id: str,
    faulted_branch_id: str | None = None,
    load_multiplier: float = 1.0,
    category_overrides: dict[str, str] | None = None,
    evaluate_restoration: bool = True,
) -> dict[str, Any]:
    """Analyze affected loads under fault/isolation and rank restoration using OpenDSS."""
    t0 = time.perf_counter()
    meta = get_network_definition(network_id)
    nid = meta["id"]

    if category_overrides:
        update_load_priorities(nid, category_overrides)

    catalog = get_load_catalog_for_network(nid)
    cat_by_bus = {c["bus_id"]: c for c in catalog}

    # Resolve target faulted branch from parameter or latest network fault simulation
    target_branch = faulted_branch_id
    if not target_branch:
        rec = get_latest_simulation_for_network(nid)
        if rec and rec.get("fault_config"):
            target_branch = rec["fault_config"].get("branch_id")
        elif rec and rec.get("recovery_result"):
            target_branch = rec["recovery_result"].get("faulted_branch_id")

    # Baseline pre-fault loads (all supplied)
    pre_lf = run_load_flow(nid, load_multiplier=load_multiplier, save_csv=False)
    pre_bus_map = {b["bus_id"]: b for b in pre_lf["buses"]}

    if not target_branch:
        # No faulted branch selected: evaluate nominal operating state
        rows = []
        for idx, c in enumerate(
            sorted(
                catalog,
                key=lambda x: (-_CATEGORY_WEIGHT[x["category"]], -pre_bus_map[x["bus_id"]]["load_kw"]),
            ),
            start=1,
        ):
            bm = pre_bus_map[c["bus_id"]]
            is_v_warn = bm["violation"] != "NONE"
            rows.append(
                {
                    "load_id": c["load_id"],
                    "category": c["category"],
                    "facility_label": c["facility_label"],
                    "bus_id": c["bus_id"],
                    "demand_kw": round(bm["load_kw"], 2),
                    "voltage_pu": round(bm["v_min_pu"], 4),
                    "status": "VOLTAGE_WARNING" if is_v_warn else "SUPPLIED",
                    "restoration_status": "SUPPLIED",
                    "restoration_priority": idx,
                    "is_affected": is_v_warn,
                }
            )
        affected_rows = [r for r in rows if r["is_affected"]]
        return {
            "network_id": nid,
            "faulted_branch_id": None,
            "label_disclaimer": (
                "Configurable demonstration labels mapped onto IEEE feeder buses (not real utility customers)."
            ),
            "summary": {
                "total_loads": len(rows),
                "total_affected_loads": len(affected_rows),
                "critical_affected_loads": sum(1 for r in affected_rows if r["category"] == "Critical"),
                "high_priority_affected_loads": sum(1 for r in affected_rows if r["category"] == "High Priority"),
                "normal_affected_loads": sum(1 for r in affected_rows if r["category"] == "Normal"),
                "total_affected_demand_kw": round(sum(r["demand_kw"] for r in affected_rows), 2),
                "critical_affected_demand_kw": round(
                    sum(r["demand_kw"] for r in affected_rows if r["category"] == "Critical"), 2
                ),
                "restorable_critical_pct": 100.0,
                "restorable_total_pct": 100.0,
            },
            "loads": rows,
            "restoration_recommendation": "No fault isolated; all loads remain connected to the substation source.",
            "recovery_summary": None,
            "execution_time_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    # Check isolated buses when faulted_branch_id is opened (prior to tie closing)
    g_iso = build_networkx_graph(nid, open_branches={target_branch}, closed_ties=set())
    upstream_buses = set(nx.node_connected_component(g_iso, meta["source_bus"]))

    # Also compute actual fault-condition voltage drops on upstream buses
    # and run actual network reconfiguration to verify which loads can truly be restored!
    recovery_res = (
        evaluate_network_reconfiguration(
            network_id=nid,
            faulted_branch_id=target_branch,
            load_multiplier=load_multiplier,
        )
        if evaluate_restoration
        else None
    )
    post_bus_map = (
        {b["bus_id"]: b for b in recovery_res["post_reconfig_loadflow"]["buses"]}
        if recovery_res
        else {}
    )

    rows = []
    for c in catalog:
        bid = c["bus_id"]
        pre_b = pre_bus_map[bid]
        demand_kw = round(pre_b["load_kw"], 2)
        is_disconnected_pre_tie = bid not in upstream_buses

        if recovery_res:
            post_b = post_bus_map.get(bid, pre_b)
            energized_after = bool(post_b["energized"])
            v_after = float(post_b["v_min_pu"])
            constraints_ok = bool(recovery_res["constraints_satisfied"])
        else:
            energized_after = not is_disconnected_pre_tie
            v_after = float(pre_b["v_min_pu"]) if energized_after else 0.0
            constraints_ok = True

        if is_disconnected_pre_tie:
            fault_status = "DISCONNECTED"
            if energized_after and constraints_ok:
                rest_status = "RESTORED"
            elif energized_after:
                rest_status = "RESTORED_LOW_V"
            else:
                rest_status = "UNRESTORED"
            is_affected = True
        elif v_after < 0.95:
            fault_status = "UNDERVOLTAGE"
            rest_status = "SUPPLIED_LOW_V"
            is_affected = True
        else:
            fault_status = "SUPPLIED"
            rest_status = "SUPPLIED"
            is_affected = False

        rows.append(
            {
                "load_id": c["load_id"],
                "category": c["category"],
                "facility_label": c["facility_label"],
                "bus_id": bid,
                "demand_kw": demand_kw,
                "voltage_pu": round(v_after, 4),
                "status": fault_status,
                "restoration_status": rest_status,
                "is_affected": is_affected,
                "disconnected_on_isolation": is_disconnected_pre_tie,
            }
        )

    # Sort strictly by priority: Affected first, then Critical > High Priority > Normal, then Demand kW desc
    rows.sort(
        key=lambda r: (
            0 if r["is_affected"] else 1,
            -_CATEGORY_WEIGHT[r["category"]],
            -r["demand_kw"],
        )
    )
    for idx, r in enumerate(rows, start=1):
        r["restoration_priority"] = idx

    affected_rows = [r for r in rows if r["is_affected"]]
    disconnected_rows = [r for r in rows if r["disconnected_on_isolation"]]

    crit_disc = [r for r in disconnected_rows if r["category"] == "Critical"]
    crit_restored = [r for r in crit_disc if r["restoration_status"].startswith("RESTORED")]
    disc_restored = [r for r in disconnected_rows if r["restoration_status"].startswith("RESTORED")]

    # Compute critical load restoration percentage (100% if no critical loads were disconnected)
    if crit_disc:
        crit_rest_pct = (
            sum(r["demand_kw"] for r in crit_restored) / sum(r["demand_kw"] for r in crit_disc)
        ) * 100.0
    else:
        crit_rest_pct = 100.0

    if disconnected_rows:
        tot_rest_pct = (
            sum(r["demand_kw"] for r in disc_restored)
            / sum(r["demand_kw"] for r in disconnected_rows)
        ) * 100.0
    else:
        tot_rest_pct = 100.0

    if recovery_res and recovery_res["restoration_supported"]:
        rec_text = (
            f"Isolate branch '{target_branch}' and close tie switch(es) "
            f"[{', '.join(recovery_res['closed_ties'])}] to restore {len(disc_restored)}/"
            f"{len(disconnected_rows)} disconnected loads ({tot_rest_pct:.1f}% of outage demand). "
            f"Critical outage load restored: {crit_rest_pct:.1f}%."
        )
    elif disconnected_rows:
        rec_text = (
            f"Isolating '{target_branch}' disconnects {len(disconnected_rows)} loads "
            f"({sum(r['demand_kw'] for r in disconnected_rows):.1f} kW). No feasible alternate tie path "
            "exists in this topology to backfeed isolated loads; local backup generation/DG dispatch required for Critical loads."
        )
    else:
        rec_text = (
            f"Faulted branch '{target_branch}' is a terminal leaf with no downstream disconnected loads."
        )

    result = {
        "network_id": nid,
        "faulted_branch_id": target_branch,
        "label_disclaimer": (
            "Configurable demonstration facility labels mapped onto IEEE feeder loads (user-editable scenario)."
        ),
        "summary": {
            "total_loads": len(rows),
            "total_affected_loads": len(affected_rows),
            "disconnected_loads_count": len(disconnected_rows),
            "critical_affected_loads": sum(1 for r in affected_rows if r["category"] == "Critical"),
            "high_priority_affected_loads": sum(1 for r in affected_rows if r["category"] == "High Priority"),
            "normal_affected_loads": sum(1 for r in affected_rows if r["category"] == "Normal"),
            "total_affected_demand_kw": round(sum(r["demand_kw"] for r in affected_rows), 2),
            "critical_affected_demand_kw": round(
                sum(r["demand_kw"] for r in affected_rows if r["category"] == "Critical"), 2
            ),
            "disconnected_demand_kw": round(sum(r["demand_kw"] for r in disconnected_rows), 2),
            "restorable_critical_pct": round(crit_rest_pct, 2),
            "restorable_total_pct": round(tot_rest_pct, 2),
        },
        "loads": rows,
        "restoration_recommendation": rec_text,
        "recovery_summary": {
            "restoration_supported": recovery_res["restoration_supported"],
            "closed_ties": recovery_res["closed_ties"],
            "constraints_satisfied": recovery_res["constraints_satisfied"],
            "min_voltage_after_pu": recovery_res["min_voltage_after_pu"],
            "engineering_explanation": recovery_res["engineering_explanation"],
        }
        if recovery_res
        else None,
        "execution_time_ms": round((time.perf_counter() - t0) * 1000.0, 2),
    }

    record_simulation_run(
        network_id=nid,
        run_kind="critical_loads",
        load_multiplier=load_multiplier,
        critical_loads_result=result,
        persist=False,
    )
    return result
