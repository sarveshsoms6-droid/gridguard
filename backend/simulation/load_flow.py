"""OpenDSS AC load-flow solver and electrical telemetry extraction."""

from __future__ import annotations

import cmath
import math
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from .network_model import DSS_LOCK, build_circuit, dss

RESULTS_DIR = Path(__file__).resolve().parent.parent / "data" / "results"
RESULTS_DIR.mkdir(parents=True, exist_ok=True)

_PHASE_MAP = {1: "A", 2: "B", 3: "C"}


def _solve_dss() -> tuple[bool, int, float]:
    """Run OpenDSS solve inside DSS_LOCK and return (converged, iterations, ms)."""
    t0 = time.perf_counter()
    dss.Text.Command("Set ControlMode=Static")
    dss.Text.Command("Set MaxIterations=100")
    dss.Text.Command("Set MaxControlIter=30")
    dss.Solution.Solve()
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return bool(dss.Solution.Converged()), int(dss.Solution.Iterations()), elapsed_ms


def _extract_bus_load_map() -> dict[str, tuple[float, float]]:
    """Return solved (kW, kvar) load absorbed at each bus."""
    bus_loads: dict[str, tuple[float, float]] = {}
    name = dss.Loads.First()
    while name:
        dss.Circuit.SetActiveElement(f"Load.{dss.Loads.Name()}")
        raw_bus = dss.CktElement.BusNames()[0].split(".")[0].lower()
        powers = dss.CktElement.TotalPowers()
        kw = float(powers[0]) if len(powers) >= 1 else 0.0
        kvar = float(powers[1]) if len(powers) >= 2 else 0.0
        prev_p, prev_q = bus_loads.get(raw_bus, (0.0, 0.0))
        bus_loads[raw_bus] = (prev_p + kw, prev_q + kvar)
        name = dss.Loads.Next()
    return bus_loads


def extract_circuit_measurements(
    meta: dict[str, Any],
    open_branches: set[str] | None = None,
    closed_ties: set[str] | None = None,
    converged: bool = True,
    iterations: int = 0,
    execution_time_ms: float = 0.0,
    skip_branch_id: str | None = None,
) -> dict[str, Any]:
    """Extract normalized bus and branch electrical measurements from active OpenDSS circuit."""
    open_set = set(open_branches or set())
    closed_ties_set = set(closed_ties or set())

    bus_loads = _extract_bus_load_map()

    buses_out: list[dict[str, Any]] = []
    violation_count = 0
    energized_voltages: list[float] = []
    min_v_pu = float("inf")
    min_v_bus = ""
    max_v_pu = 0.0
    max_v_bus = ""

    for bus_meta in meta["buses"]:
        bid = bus_meta["bus_id"]
        dss.Circuit.SetActiveBus(bid)
        nodes = list(dss.Bus.Nodes())
        kv_ln_base = float(dss.Bus.kVBase())
        if kv_ln_base <= 0:
            kv_ln_base = float(bus_meta["base_kv_ln"])
        kv_ll_base = kv_ln_base * math.sqrt(3.0)

        pu_mag_ang = list(dss.Bus.puVmagAngle())
        volts_re_im = list(dss.Bus.Voltages())

        v_pu_phases: dict[str, float | None] = {"A": None, "B": None, "C": None}
        v_kv_ln_phases: dict[str, float | None] = {"A": None, "B": None, "C": None}
        v_angle_deg_phases: dict[str, float | None] = {"A": None, "B": None, "C": None}
        phasor_kv: dict[str, complex] = {}

        for idx, node_num in enumerate(nodes):
            ph_key = _PHASE_MAP.get(node_num)
            if not ph_key:
                continue
            v_pu = float(pu_mag_ang[2 * idx]) if 2 * idx < len(pu_mag_ang) else 0.0
            ang = float(pu_mag_ang[2 * idx + 1]) if 2 * idx + 1 < len(pu_mag_ang) else 0.0
            re_v = float(volts_re_im[2 * idx]) if 2 * idx < len(volts_re_im) else 0.0
            im_v = float(volts_re_im[2 * idx + 1]) if 2 * idx + 1 < len(volts_re_im) else 0.0
            c_kv = complex(re_v / 1000.0, im_v / 1000.0)

            v_pu_phases[ph_key] = round(v_pu, 6)
            v_kv_ln_phases[ph_key] = round(abs(c_kv), 6)
            v_angle_deg_phases[ph_key] = round(ang, 3)
            phasor_kv[ph_key] = c_kv

        # Compute true Line-to-Line voltages from complex phase-to-neutral phasors
        v_ll_kv: dict[str, float | None] = {"AB": None, "BC": None, "CA": None}
        v_ll_pu: dict[str, float | None] = {"AB": None, "BC": None, "CA": None}
        for pair, p1, p2 in (("AB", "A", "B"), ("BC", "B", "C"), ("CA", "C", "A")):
            if p1 in phasor_kv and p2 in phasor_kv:
                mag_ll = abs(phasor_kv[p1] - phasor_kv[p2])
                v_ll_kv[pair] = round(mag_ll, 6)
                v_ll_pu[pair] = round(mag_ll / kv_ll_base, 6) if kv_ll_base > 0 else None

        active_pus = [v for v in v_pu_phases.values() if v is not None]
        energized = any(v > 1e-3 for v in active_pus)

        if energized and active_pus:
            v_min = min(active_pus)
            v_max = max(active_pus)
            v_avg = sum(active_pus) / len(active_pus)
            unbal = ((max(abs(v - v_avg) for v in active_pus)) / v_avg * 100.0) if v_avg > 0 else 0.0
            if not bus_meta["is_source"]:
                energized_voltages.append(v_avg)
                if v_min < min_v_pu:
                    min_v_pu = v_min
                    min_v_bus = bid
                if v_max > max_v_pu:
                    max_v_pu = v_max
                    max_v_bus = bid

            if v_min < 0.90:
                violation = "UNDERVOLTAGE_CRIT"
                violation_count += 1
            elif v_min < 0.95:
                violation = "UNDERVOLTAGE_WARN"
                violation_count += 1
            elif v_max > 1.05:
                violation = "OVERVOLTAGE"
                violation_count += 1
            else:
                violation = "NONE"
        else:
            v_min = 0.0
            v_max = 0.0
            v_avg = 0.0
            unbal = 0.0
            violation = "DE_ENERGIZED"

        load_p, load_q = bus_loads.get(bid.lower(), (0.0, 0.0))

        buses_out.append(
            {
                "bus_id": bid,
                "is_source": bus_meta["is_source"],
                "base_kv_ll": round(kv_ll_base, 5),
                "base_kv_ln": round(kv_ln_base, 5),
                "phases": bus_meta["phases"],
                "energized": energized,
                "v_pu_phases": v_pu_phases,
                "v_kv_ln_phases": v_kv_ln_phases,
                "v_angle_deg_phases": v_angle_deg_phases,
                "v_ll_kv": v_ll_kv,
                "v_ll_pu": v_ll_pu,
                "v_min_pu": round(v_min, 6),
                "v_max_pu": round(v_max, 6),
                "v_avg_pu": round(v_avg, 6),
                "unbalance_pct": round(unbal, 3),
                "load_kw": round(load_p, 3),
                "load_kvar": round(load_q, 3),
                "violation": violation,
            }
        )

    # Extract Branch Currents, Power Flows, and Losses
    branches_out: list[dict[str, Any]] = []
    max_loading_pct = 0.0
    overloaded_count = 0
    total_branch_loss_kw = 0.0
    total_branch_loss_kvar = 0.0

    for br in meta["branches"]:
        br_id = br["branch_id"]
        is_open = (br_id in open_set) or (
            br["normally_open"] and br_id not in closed_ties_set
        )
        i_phases: dict[str, float | None] = {"A": None, "B": None, "C": None}
        i_angles: dict[str, float | None] = {"A": None, "B": None, "C": None}
        p_kw = 0.0
        q_kvar = 0.0
        loss_kw = 0.0
        loss_kvar = 0.0

        if not is_open:
            if br_id == skip_branch_id:
                elements = [f"Line.{br_id}_seg1"]
            elif meta["id"] == "ieee13" and br_id == "Reg1":
                elements = ["Transformer.Reg1A", "Transformer.Reg1B", "Transformer.Reg1C"]
            else:
                elements = [br["dss_element"]]

            for elem in elements:
                ok = dss.Circuit.SetActiveElement(elem)
                if ok < 0:
                    continue
                n_phases = int(dss.CktElement.NumPhases())
                node_order = list(dss.CktElement.NodeOrder())[:n_phases]
                curr_mag_ang = list(dss.CktElement.CurrentsMagAng())
                powers = list(dss.CktElement.Powers())
                losses = dss.CktElement.Losses()

                # Terminal 1 phase currents & powers
                n_cond_t1 = max(n_phases, len(node_order))
                for idx, node_num in enumerate(node_order):
                    ph_key = _PHASE_MAP.get(node_num)
                    if ph_key and 2 * idx + 1 < len(curr_mag_ang):
                        i_phases[ph_key] = round(float(curr_mag_ang[2 * idx]), 3)
                        i_angles[ph_key] = round(float(curr_mag_ang[2 * idx + 1]), 2)
                for idx in range(n_cond_t1):
                    if 2 * idx + 1 < len(powers):
                        p_kw += float(powers[2 * idx])
                        q_kvar += float(powers[2 * idx + 1])

                loss_kw += float(losses[0]) / 1000.0
                loss_kvar += float(losses[1]) / 1000.0

        active_currents = [c for c in i_phases.values() if c is not None]
        i_max = max(active_currents) if active_currents else 0.0
        norm_amps = float(br["norm_amps"])
        loading_pct = (i_max / norm_amps * 100.0) if norm_amps > 0 else 0.0
        if not is_open:
            max_loading_pct = max(max_loading_pct, loading_pct)
            if loading_pct > 100.0:
                overloaded_count += 1
            total_branch_loss_kw += loss_kw
            total_branch_loss_kvar += loss_kvar

        if is_open or abs(p_kw) < 1e-3:
            flow_dir = "zero"
        elif p_kw >= 0:
            flow_dir = "from_to"
        else:
            flow_dir = "to_from"

        branches_out.append(
            {
                "branch_id": br_id,
                "kind": br["kind"],
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "phases": br["phases"],
                "length_km": round(float(br["length_km"]), 4),
                "is_open": is_open,
                "normally_open": bool(br["normally_open"]),
                "i_amps_phases": i_phases,
                "i_angle_deg_phases": i_angles,
                "i_max_amps": round(i_max, 3),
                "norm_amps": norm_amps,
                "loading_pct": round(loading_pct, 2),
                "p_kw": round(p_kw, 3),
                "q_kvar": round(q_kvar, 3),
                "s_kva": round(math.hypot(p_kw, q_kvar), 3),
                "loss_kw": round(loss_kw, 4),
                "loss_kvar": round(loss_kvar, 4),
                "power_flow_direction": flow_dir,
            }
        )

    # Circuit totals from OpenDSS
    total_pwr = dss.Circuit.TotalPower()  # Returns kW, kvar delivered *to* circuit (negative = gen)
    total_gen_kw = -float(total_pwr[0])
    total_gen_kvar = -float(total_pwr[1])
    total_load_kw = sum(b["load_kw"] for b in buses_out)
    total_load_kvar = sum(b["load_kvar"] for b in buses_out)
    circ_losses = dss.Circuit.Losses()
    total_loss_kw = float(circ_losses[0]) / 1000.0
    total_loss_kvar = float(circ_losses[1]) / 1000.0
    loss_pct = (total_loss_kw / total_gen_kw * 100.0) if total_gen_kw > 1e-3 else 0.0

    if min_v_pu == float("inf"):
        min_v_pu = 0.0
    avg_bus_v = (
        sum(energized_voltages) / len(energized_voltages) if energized_voltages else 0.0
    )

    if not converged or violation_count > 0 or overloaded_count > 0 or max_loading_pct > 90.0:
        network_status = "WARNING"
    else:
        network_status = "NORMAL"

    return {
        "network_id": meta["id"],
        "network_name": meta["name"],
        "converged": converged,
        "iterations": iterations,
        "execution_time_ms": round(execution_time_ms, 3),
        "network_status": network_status,
        "buses": buses_out,
        "branches": branches_out,
        "summary": {
            "total_buses": len(buses_out),
            "total_branches": len(branches_out),
            "total_load_kw": round(total_load_kw, 3),
            "total_load_kvar": round(total_load_kvar, 3),
            "total_gen_kw": round(total_gen_kw, 3),
            "total_gen_kvar": round(total_gen_kvar, 3),
            "total_loss_kw": round(total_loss_kw, 3),
            "total_loss_kvar": round(total_loss_kvar, 3),
            "branch_loss_kw": round(total_branch_loss_kw, 3),
            "loss_pct": round(loss_pct, 3),
            "min_bus_voltage_pu": round(min_v_pu, 6),
            "min_bus_id": min_v_bus,
            "max_bus_voltage_pu": round(max_v_pu, 6),
            "max_bus_id": max_v_bus,
            "avg_bus_voltage_pu": round(avg_bus_v, 6),
            "voltage_violations_count": violation_count,
            "overloaded_branches_count": overloaded_count,
            "network_loading_pct": round(max_loading_pct, 2),
        },
        "unit_conventions": {
            "bus_voltage_pu": "Per-unit on bus nominal L-N base kV",
            "bus_voltage_ln": "kV RMS (Line-to-Neutral)",
            "bus_voltage_ll": "kV RMS (Line-to-Line)",
            "branch_current": "Amperes RMS",
            "active_power": "kW",
            "reactive_power": "kvar",
        },
    }


def _export_loadflow_csv(result: dict[str, Any]) -> dict[str, str]:
    """Persist bus & branch simulation results as CSV artifacts."""
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    net_id = result["network_id"]

    bus_rows = []
    for b in result["buses"]:
        bus_rows.append(
            {
                "bus_id": b["bus_id"],
                "base_kv_ll": b["base_kv_ll"],
                "va_pu": b["v_pu_phases"]["A"],
                "vb_pu": b["v_pu_phases"]["B"],
                "vc_pu": b["v_pu_phases"]["C"],
                "vab_kv": b["v_ll_kv"]["AB"],
                "vbc_kv": b["v_ll_kv"]["BC"],
                "vca_kv": b["v_ll_kv"]["CA"],
                "load_kw": b["load_kw"],
                "load_kvar": b["load_kvar"],
                "violation": b["violation"],
            }
        )
    bus_csv = RESULTS_DIR / f"loadflow_{net_id}_buses_{ts}.csv"
    pd.DataFrame(bus_rows).to_csv(bus_csv, index=False)

    br_rows = []
    for br in result["branches"]:
        br_rows.append(
            {
                "branch_id": br["branch_id"],
                "from_bus": br["from_bus"],
                "to_bus": br["to_bus"],
                "ia_amps": br["i_amps_phases"]["A"],
                "ib_amps": br["i_amps_phases"]["B"],
                "ic_amps": br["i_amps_phases"]["C"],
                "p_kw": br["p_kw"],
                "q_kvar": br["q_kvar"],
                "loss_kw": br["loss_kw"],
                "loading_pct": br["loading_pct"],
                "direction": br["power_flow_direction"],
                "is_open": br["is_open"],
            }
        )
    br_csv = RESULTS_DIR / f"loadflow_{net_id}_branches_{ts}.csv"
    pd.DataFrame(br_rows).to_csv(br_csv, index=False)

    return {"buses_csv": str(bus_csv), "branches_csv": str(br_csv)}


def run_load_flow(
    network_id: str,
    load_multiplier: float = 1.0,
    open_branches: set[str] | None = None,
    closed_ties: set[str] | None = None,
    save_csv: bool = True,
) -> dict[str, Any]:
    """Build circuit, solve AC power flow in OpenDSS, and return formatted results."""
    with DSS_LOCK:
        meta = build_circuit(
            network_id=network_id,
            load_multiplier=load_multiplier,
            open_branches=open_branches,
            closed_ties=closed_ties,
        )
        converged, iterations, elapsed_ms = _solve_dss()
        result = extract_circuit_measurements(
            meta=meta,
            open_branches=open_branches,
            closed_ties=closed_ties,
            converged=converged,
            iterations=iterations,
            execution_time_ms=elapsed_ms,
        )

    result["load_multiplier"] = load_multiplier
    if save_csv:
        result["exported_csv"] = _export_loadflow_csv(result)
    return result
