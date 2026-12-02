"""Fault detection and type classification from sensor measurement deltas."""

from __future__ import annotations

import cmath
import math
from typing import Any


def detect_fault(
    normal_obs: dict[str, Any],
    fault_obs: dict[str, Any],
    voltage_drop_threshold_pu: float = 0.03,
    current_ratio_threshold: float = 1.35,
    noise_pct: float = 0.0,
) -> dict[str, Any]:
    """Detect abnormal electrical conditions by comparing normal vs fault observations.

    Operates strictly on monitored sensor measurements without ground-truth fault info.
    """
    norm_buses = normal_obs.get("bus_measurements", {})
    fault_buses = fault_obs.get("bus_measurements", {})
    norm_branches = normal_obs.get("branch_measurements", {})
    fault_branches = fault_obs.get("branch_measurements", {})

    bus_voltage_drops: dict[str, float] = {}
    phase_drops: dict[str, list[float]] = {"A": [], "B": [], "C": []}
    affected_buses: list[str] = []
    phase_phasor_deltas: dict[str, list[complex]] = {"A": [], "B": [], "C": []}

    for bid, f_bus in fault_buses.items():
        n_bus = norm_buses.get(bid)
        if not n_bus:
            continue
        max_drop = 0.0
        for ph in ("A", "B", "C"):
            vn = n_bus["v_pu_phases"].get(ph)
            vf = f_bus["v_pu_phases"].get(ph)
            if vn is not None and vf is not None:
                drop = max(0.0, float(vn) - float(vf))
                phase_drops[ph].append(drop)
                max_drop = max(max_drop, drop)

                ang_n = math.radians(float(n_bus["v_angle_deg_phases"].get(ph) or 0.0))
                ang_f = math.radians(float(f_bus["v_angle_deg_phases"].get(ph) or 0.0))
                phasor_n = cmath.rect(float(vn), ang_n)
                phasor_f = cmath.rect(float(vf), ang_f)
                phase_phasor_deltas[ph].append(phasor_n - phasor_f)

        bus_voltage_drops[bid] = round(max_drop, 6)
        if max_drop >= voltage_drop_threshold_pu:
            affected_buses.append(bid)

    max_v_drop_pu = max(bus_voltage_drops.values()) if bus_voltage_drops else 0.0
    max_v_drop_pct = max_v_drop_pu * 100.0

    max_i_change = 0.0
    max_i_ratio = 1.0
    residual_zero_seq_max = 0.0
    max_branch_phase_curr = 0.0

    for br_id, f_br in fault_branches.items():
        n_br = norm_branches.get(br_id)
        if not n_br:
            continue
        i0_complex = 0j
        for ph in ("A", "B", "C"):
            in_val = n_br["i_amps_phases"].get(ph)
            if_val = f_br["i_amps_phases"].get(ph)
            if in_val is not None and if_val is not None:
                delta_i = abs(float(if_val) - float(in_val))
                max_i_change = max(max_i_change, delta_i)
                denom = max(float(in_val), 10.0)
                max_i_ratio = max(max_i_ratio, float(if_val) / denom)
                max_branch_phase_curr = max(max_branch_phase_curr, float(if_val))

                ang_f = math.radians(float(f_br["i_angle_deg_phases"].get(ph) or 0.0))
                ang_n = math.radians(float(n_br["i_angle_deg_phases"].get(ph) or 0.0))
                i0_complex += cmath.rect(float(if_val), ang_f) - cmath.rect(float(in_val), ang_n)

        residual_zero_seq_max = max(residual_zero_seq_max, abs(i0_complex))

    # Calibrated detection confidence based on noise floor SNR
    effective_sigma_v = max(0.005, (noise_pct / 100.0) * 1.15)
    z_v = max_v_drop_pu / effective_sigma_v
    z_i = max_i_change / max(25.0, effective_sigma_v * 1500.0)
    snr_score = max(z_v, z_i)
    confidence = 1.0 / (1.0 + math.exp(-0.85 * (snr_score - 3.2)))

    fault_detected = (
        max_v_drop_pu >= voltage_drop_threshold_pu
        or (max_i_ratio >= current_ratio_threshold and max_i_change >= 35.0)
    )

    if not fault_detected:
        detected_type = "NONE"
    else:
        # Classify LG / LL / LLG / LLL from sensor phase disturbance pattern
        ph_max_mag = {}
        for ph in ("A", "B", "C"):
            mags = [abs(z) for z in phase_phasor_deltas[ph]]
            ph_max_mag[ph] = max(mags) if mags else 0.0

        peak_ph = max(ph_max_mag.values()) if ph_max_mag else 0.0
        disturbed_phases = [
            ph for ph, val in ph_max_mag.items() if peak_ph > 0 and val >= 0.48 * peak_ph
        ]

        if len(disturbed_phases) <= 1:
            detected_type = "LG"
        elif len(disturbed_phases) == 3:
            min_ph = min(ph_max_mag.values())
            if peak_ph > 0 and (min_ph / peak_ph) >= 0.62:
                detected_type = "LLL"
            else:
                detected_type = "LLG"
        else:
            # Distinguish LL vs LLG via zero-sequence residual current ratio
            i0_ratio = (
                residual_zero_seq_max / max(max_branch_phase_curr, 1.0)
                if max_branch_phase_curr > 0
                else 0.0
            )
            detected_type = "LLG" if i0_ratio > 0.14 else "LL"

    return {
        "fault_detected": bool(fault_detected),
        "detected_fault_type": detected_type,
        "detection_confidence": round(confidence, 4),
        "affected_buses": sorted(affected_buses),
        "bus_voltage_drops_pu": bus_voltage_drops,
        "max_voltage_drop_pu": round(max_v_drop_pu, 6),
        "max_voltage_drop_pct": round(max_v_drop_pct, 3),
        "max_current_change_amps": round(max_i_change, 2),
        "max_current_ratio": round(max_i_ratio, 3),
        "snr_z_score": round(snr_score, 3),
    }
