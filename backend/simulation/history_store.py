"""Thread-safe shared simulation history store for GRIDGUARD 2.0 modules.

Maintains strict isolation between simulation runs via unique `simulation_id`
and per-network snapshots so data across networks or runs is never mixed.
"""

from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HISTORY_DIR = Path(__file__).resolve().parent.parent / "data" / "history"
HISTORY_DIR.mkdir(parents=True, exist_ok=True)

_HISTORY_LOCK = threading.RLock()
_SIM_RECORDS: dict[str, dict[str, Any]] = {}
_SIM_ORDER: list[str] = []  # newest first
_LATEST_BY_NETWORK: dict[str, str] = {}
_MAX_IN_MEMORY = 150


def record_simulation_run(
    network_id: str,
    run_kind: str,
    load_multiplier: float = 1.0,
    loadflow_snapshot: dict[str, Any] | None = None,
    fault_result: dict[str, Any] | None = None,
    localization_result: dict[str, Any] | None = None,
    sensor_buses: list[str] | None = None,
    recovery_result: dict[str, Any] | None = None,
    prediction_result: dict[str, Any] | None = None,
    critical_loads_result: dict[str, Any] | None = None,
    resilience_result: dict[str, Any] | None = None,
    simulation_id: str | None = None,
    persist: bool = True,
) -> dict[str, Any]:
    """Create or update an isolated simulation run entry and return summary metadata."""
    nid = network_id.strip().lower()
    now_iso = datetime.now(timezone.utc).isoformat()
    sid = simulation_id or f"sim_{uuid.uuid4().hex[:10]}"

    with _HISTORY_LOCK:
        existing = _SIM_RECORDS.get(sid)
        if existing:
            if existing["network_id"] != nid:
                raise ValueError(
                    f"Simulation '{sid}' belongs to network '{existing['network_id']}', not '{nid}'."
                )
            entry = existing
            entry["updated_at"] = now_iso
        else:
            entry = {
                "simulation_id": sid,
                "network_id": nid,
                "run_kind": run_kind,
                "timestamp": now_iso,
                "updated_at": now_iso,
                "load_multiplier": float(load_multiplier),
                "sensor_buses": list(sensor_buses) if sensor_buses else [],
                "fault_config": None,
                "loadflow_snapshot": None,
                "fault_result": None,
                "localization_result": None,
                "recovery_result": None,
                "prediction_result": None,
                "critical_loads_result": None,
                "resilience_result": None,
            }
            _SIM_RECORDS[sid] = entry
            _SIM_ORDER.insert(0, sid)
            if len(_SIM_ORDER) > _MAX_IN_MEMORY:
                old_id = _SIM_ORDER.pop()
                _SIM_RECORDS.pop(old_id, None)

        if loadflow_snapshot is not None:
            entry["loadflow_snapshot"] = loadflow_snapshot
        if fault_result is not None:
            entry["fault_result"] = fault_result
            entry["fault_config"] = fault_result.get("fault_config")
            if fault_result.get("normal_observations"):
                entry["sensor_buses"] = list(
                    fault_result["normal_observations"].get("sensor_buses_configured", [])
                )
        if localization_result is not None:
            entry["localization_result"] = localization_result
        if sensor_buses is not None:
            entry["sensor_buses"] = list(sensor_buses)
        if recovery_result is not None:
            entry["recovery_result"] = recovery_result
        if prediction_result is not None:
            entry["prediction_result"] = prediction_result
        if critical_loads_result is not None:
            entry["critical_loads_result"] = critical_loads_result
        if resilience_result is not None:
            entry["resilience_result"] = resilience_result

        _LATEST_BY_NETWORK[nid] = sid

        if persist:
            compact = _compact_summary(entry)
            (HISTORY_DIR / f"{sid}.json").write_text(
                json.dumps(compact, indent=2), encoding="utf-8"
            )

        return _compact_summary(entry)


def _compact_summary(entry: dict[str, Any]) -> dict[str, Any]:
    lf = entry.get("loadflow_snapshot") or (
        (entry.get("fault_result") or {}).get("fault_snapshot")
    )
    summary = (lf or {}).get("summary", {})
    fc = entry.get("fault_config")
    loc = entry.get("localization_result")
    return {
        "simulation_id": entry["simulation_id"],
        "network_id": entry["network_id"],
        "run_kind": entry["run_kind"],
        "timestamp": entry["timestamp"],
        "load_multiplier": entry["load_multiplier"],
        "sensor_buses": entry.get("sensor_buses", []),
        "network_status": (lf or {}).get("network_status", "STANDBY"),
        "total_load_kw": summary.get("total_load_kw"),
        "total_loss_kw": summary.get("total_loss_kw"),
        "min_bus_voltage_pu": summary.get("min_bus_voltage_pu"),
        "fault_type": fc.get("fault_type") if fc else None,
        "fault_branch_id": fc.get("branch_id") if fc else None,
        "estimated_branch_id": loc.get("estimated_branch_id") if loc else None,
        "localization_error_km": loc.get("localization_error_km") if loc else None,
        "has_prediction": entry.get("prediction_result") is not None,
        "has_critical_loads": entry.get("critical_loads_result") is not None,
        "has_resilience": entry.get("resilience_result") is not None,
    }


def get_simulation_record(simulation_id: str) -> dict[str, Any]:
    """Return full simulation record by ID."""
    with _HISTORY_LOCK:
        if simulation_id in _SIM_RECORDS:
            return _SIM_RECORDS[simulation_id]
    raise KeyError(f"Simulation '{simulation_id}' not found in active history.")


def get_latest_simulation_for_network(network_id: str) -> dict[str, Any] | None:
    """Return latest stored full simulation record for `network_id`, or None."""
    nid = network_id.strip().lower()
    with _HISTORY_LOCK:
        sid = _LATEST_BY_NETWORK.get(nid)
        if sid and sid in _SIM_RECORDS:
            return _SIM_RECORDS[sid]
    return None


def list_simulation_history(
    network_id: str | None = None,
    limit: int = 30,
) -> list[dict[str, Any]]:
    """Return compact summaries of simulation runs, optionally filtered by network_id."""
    nid = network_id.strip().lower() if network_id else None
    with _HISTORY_LOCK:
        items = []
        for sid in _SIM_ORDER:
            rec = _SIM_RECORDS.get(sid)
            if not rec:
                continue
            if nid and rec["network_id"] != nid:
                continue
            items.append(_compact_summary(rec))
            if len(items) >= limit:
                break
        return items
