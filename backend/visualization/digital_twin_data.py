"""Interactive Digital Twin data model & live state synchronization builder.

Strictly simulation-driven using OpenDSS topology and power-flow outputs.
Does not invent network connectivity or claim connection to physical grid hardware.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from simulation.history_store import get_latest_simulation_for_network, get_simulation_record
from simulation.load_flow import run_load_flow
from simulation.network_model import get_network_definition


def get_digital_twin_network(network_id: str = "ieee33") -> dict[str, Any]:
    """Return static structural topology of the digital twin for `network_id`."""
    meta = get_network_definition(network_id)
    loads_meta = []
    switches_meta = []
    transformers_meta = []

    for br in meta["branches"]:
        if br["kind"] == "Transformer":
            transformers_meta.append(
                {
                    "branch_id": br["branch_id"],
                    "from_bus": br["from_bus"],
                    "to_bus": br["to_bus"],
                    "norm_amps": br["norm_amps"],
                }
            )
        if br["kind"] in ("Switch", "TieSwitch") or br["normally_open"]:
            switches_meta.append(
                {
                    "branch_id": br["branch_id"],
                    "from_bus": br["from_bus"],
                    "to_bus": br["to_bus"],
                    "normally_open": bool(br["normally_open"]),
                }
            )

    # Identify buses that carry loads using a quick baseline check or metadata
    lf = run_load_flow(network_id=meta["id"], load_multiplier=1.0, save_csv=False)
    for b in lf["buses"]:
        if b["load_kw"] > 0 or b["load_kvar"] > 0:
            loads_meta.append(
                {
                    "load_id": f"LD_{b['bus_id']}",
                    "bus_id": b["bus_id"],
                    "nominal_kw": round(b["load_kw"], 2),
                    "nominal_kvar": round(b["load_kvar"], 2),
                }
            )

    return {
        "network_id": meta["id"],
        "name": meta["name"],
        "description": meta["description"],
        "base_kv_ll": meta["base_kv_ll"],
        "base_kv_ln": round(meta["base_kv_ln"], 4),
        "source_bus": meta["source_bus"],
        "buses": meta["buses"],
        "branches": meta["branches"],
        "transformers": transformers_meta,
        "switches": switches_meta,
        "loads": loads_meta,
        "default_sensors": meta["default_sensors"],
        "supports_restoration": meta["supports_restoration"],
        "simulation_disclaimer": (
            "Simulation-driven Digital Twin powered by OpenDSSDirect AC power flow. "
            "Not connected to live physical utility grid hardware."
        ),
    }


def build_digital_twin_state(
    network_id: str = "ieee33",
    simulation_id: str | None = None,
    sensor_buses: list[str] | None = None,
    risk_by_branch: dict[str, str] | None = None,
    loadflow_override: dict[str, Any] | None = None,
    fault_override: dict[str, Any] | None = None,
    recovery_override: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble live Digital Twin state (buses, branches, sensors, loads, switches)."""
    meta = get_network_definition(network_id)
    record = None

    if simulation_id:
        record = get_simulation_record(simulation_id)
        if record["network_id"] != meta["id"]:
            raise ValueError(
                f"Simulation '{simulation_id}' belongs to '{record['network_id']}', not '{meta['id']}'."
            )
    else:
        record = get_latest_simulation_for_network(meta["id"])

    lf_res = loadflow_override
    fault_res = fault_override
    rec_res = recovery_override
    loc_res = None

    if record:
        if lf_res is None:
            lf_res = record.get("loadflow_snapshot")
        if fault_res is None:
            fault_res = record.get("fault_result")
        if rec_res is None:
            rec_res = record.get("recovery_result")
        loc_res = record.get("localization_result")

    # Determine active snapshot priority: recovery post-reconfig > fault snapshot > loadflow
    active_snapshot = None
    mode = "NORMAL_LOADFLOW"
    faulted_branch_id = None
    fault_alpha = None
    estimated_branch_id = None
    estimated_alpha = None
    closed_ties: list[str] = []
    open_branches: list[str] = []

    if rec_res and rec_res.get("post_reconfig_loadflow"):
        active_snapshot = rec_res["post_reconfig_loadflow"]
        mode = "RECONFIGURATION_RECOVERY"
        faulted_branch_id = rec_res.get("faulted_branch_id")
        closed_ties = list(rec_res.get("closed_ties", []))
        open_branches = list(rec_res.get("open_branches", []))
    elif fault_res and fault_res.get("fault_snapshot"):
        active_snapshot = fault_res["fault_snapshot"]
        mode = "FAULT_TRANSIENT_STEADY_STATE"
        fc = fault_res.get("fault_config", {})
        faulted_branch_id = fc.get("branch_id")
        fault_alpha = fc.get("alpha")
        if loc_res:
            estimated_branch_id = loc_res.get("estimated_branch_id")
            estimated_alpha = loc_res.get("estimated_alpha")
    elif lf_res:
        active_snapshot = lf_res
        mode = "LOADFLOW_STEADY_STATE"
    else:
        # Execute clean nominal OpenDSS load flow on demand so Twin never displays stale/fake data
        active_snapshot = run_load_flow(network_id=meta["id"], load_multiplier=1.0, save_csv=False)
        mode = "LOADFLOW_STEADY_STATE"

    sensors = list(sensor_buses) if sensor_buses else (
        list(record["sensor_buses"]) if record and record.get("sensor_buses") else list(meta["default_sensors"])
    )
    sensor_set = set(sensors)
    risk_map = risk_by_branch or {}

    bus_map = {b["bus_id"]: b for b in active_snapshot["buses"]}
    br_map = {br["branch_id"]: br for br in active_snapshot["branches"]}

    # Build enriched branch visual states: NORMAL(green), WARNING(yellow), HIGH_RISK(orange), FAULT(red), OPEN(slate)
    branches_state: list[dict[str, Any]] = []
    for br_meta in meta["branches"]:
        bid = br_meta["branch_id"]
        bm = br_map.get(bid, {})
        is_open = bool(bm.get("is_open", br_meta["normally_open"]))
        loading = float(bm.get("loading_pct", 0.0))
        to_bus_m = bus_map.get(br_meta["to_bus"], {})
        from_bus_m = bus_map.get(br_meta["from_bus"], {})
        risk_cat = risk_map.get(bid, "Low Risk")

        v_warn = (
            to_bus_m.get("violation") in ("UNDERVOLTAGE_WARN", "OVERVOLTAGE")
            or from_bus_m.get("violation") in ("UNDERVOLTAGE_WARN", "OVERVOLTAGE")
        )
        v_crit = (
            to_bus_m.get("violation") == "UNDERVOLTAGE_CRIT"
            or from_bus_m.get("violation") == "UNDERVOLTAGE_CRIT"
        )

        if bid == faulted_branch_id or v_crit:
            visual_state = "FAULT"
        elif is_open:
            visual_state = "OPEN"
        elif risk_cat in ("High Risk", "Critical Risk") or loading >= 90.0:
            visual_state = "HIGH_RISK"
        elif loading >= 75.0 or v_warn or risk_cat == "Medium Risk":
            visual_state = "WARNING"
        else:
            visual_state = "NORMAL"

        branches_state.append(
            {
                **bm,
                "kind": br_meta["kind"],
                "risk_category": risk_cat,
                "visual_state": visual_state,
                "is_faulted": bid == faulted_branch_id,
                "is_estimated_fault": bid == estimated_branch_id,
            }
        )

    # Sensor live readings
    sensor_readings: list[dict[str, Any]] = []
    for s_bus in sensors:
        bm = bus_map.get(s_bus)
        if not bm:
            continue
        incident = [
            br for br in active_snapshot["branches"]
            if (br["from_bus"] == s_bus or br["to_bus"] == s_bus) and not br["is_open"]
        ]
        max_inc_amps = max((br["i_max_amps"] for br in incident), default=0.0)
        sensor_status = "FAULT_SENSED" if bm["violation"] == "UNDERVOLTAGE_CRIT" else (
            "WARNING" if bm["violation"] in ("UNDERVOLTAGE_WARN", "OVERVOLTAGE") else "MONITORING"
        )
        sensor_readings.append(
            {
                "bus_id": s_bus,
                "v_min_pu": bm["v_min_pu"],
                "v_avg_pu": bm["v_avg_pu"],
                "v_pu_phases": bm["v_pu_phases"],
                "v_angle_deg_phases": bm["v_angle_deg_phases"],
                "incident_branches": [br["branch_id"] for br in incident],
                "max_incident_current_amps": round(max_inc_amps, 2),
                "sensor_status": sensor_status,
            }
        )

    # Load elements
    loads_state: list[dict[str, Any]] = []
    for bm in active_snapshot["buses"]:
        if bm["load_kw"] > 0 or not bm["energized"]:
            if bm["load_kw"] > 0 or bm["bus_id"] in {
                b["bus_id"] for b in meta["buses"] if not b["is_source"]
            }:
                if bm["load_kw"] > 0:
                    loads_state.append(
                        {
                            "load_id": f"LD_{bm['bus_id']}",
                            "bus_id": bm["bus_id"],
                            "load_kw": bm["load_kw"],
                            "load_kvar": bm["load_kvar"],
                            "energized": bm["energized"],
                            "v_min_pu": bm["v_min_pu"],
                            "status": "SUPPLIED" if bm["energized"] else "DISCONNECTED",
                        }
                    )

    overall_status = (
        "FAULT DETECTED"
        if faulted_branch_id and mode == "FAULT_TRANSIENT_STEADY_STATE"
        else active_snapshot["network_status"]
    )

    return {
        "network_id": meta["id"],
        "network_name": meta["name"],
        "simulation_id": record["simulation_id"] if record else None,
        "mode": mode,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "network_status": overall_status,
        "load_multiplier": active_snapshot.get("load_multiplier", record.get("load_multiplier", 1.0) if record else 1.0),
        "faulted_branch_id": faulted_branch_id,
        "fault_alpha": fault_alpha,
        "estimated_branch_id": estimated_branch_id,
        "estimated_alpha": estimated_alpha,
        "open_branches": open_branches,
        "closed_ties": closed_ties,
        "sensor_buses": [s for s in sensors if s in sensor_set],
        "buses": active_snapshot["buses"],
        "branches": branches_state,
        "sensors": sensor_readings,
        "loads": loads_state,
        "summary": active_snapshot["summary"],
        "simulation_disclaimer": (
            "Simulation-driven Digital Twin synchronized to OpenDSS results — not connected to physical SCADA hardware."
        ),
    }
