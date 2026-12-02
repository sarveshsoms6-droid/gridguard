"""OpenDSS power distribution network definitions and topology utilities.

Implements two standard IEEE test feeders:
1. IEEE 13-Bus Test Feeder (unbalanced 4.16 kV / 0.48 kV radial feeder with voltage
   regulators, single/two/three-phase laterals, capacitor banks, and switch).
2. IEEE 33-Bus Test Feeder (Baran & Wu 1989 12.66 kV radial feeder with 32
   sectionalizing branches and 5 normally-open tie switches for restoration).
"""

from __future__ import annotations

import math
import threading
from typing import Any

import networkx as nx

try:
    import opendssdirect as dss
    OPENDSS_AVAILABLE = True
    OPENDSS_IMPORT_ERROR = ""
except Exception as exc:  # pragma: no cover - surfaced explicitly if missing
    dss = None  # type: ignore[assignment]
    OPENDSS_AVAILABLE = False
    OPENDSS_IMPORT_ERROR = str(exc)

# OpenDSSDirect wraps a single C-API circuit state per process; guard all builds/solves.
DSS_LOCK = threading.RLock()

FT_TO_KM = 0.0003048


def is_opendss_available() -> tuple[bool, str]:
    """Return whether OpenDSSDirect is importable and its version string."""
    if not OPENDSS_AVAILABLE or dss is None:
        return False, OPENDSS_IMPORT_ERROR or "opendssdirect not available"
    try:
        with DSS_LOCK:
            ver = dss.Basic.Version()
        return True, str(ver).strip()
    except Exception as exc:
        return False, str(exc)


# ---------------------------------------------------------------------------
# IEEE 33-Bus Data (Baran & Wu, 1989)
# ---------------------------------------------------------------------------
_IEEE33_BRANCHES_RAW: list[tuple[str, str, str, float, float, float, bool]] = [
    # (branch_id, from_bus, to_bus, r_ohm, x_ohm, norm_amps, normally_open)
    ("L1", "1", "2", 0.0922, 0.0470, 400.0, False),
    ("L2", "2", "3", 0.4930, 0.2511, 400.0, False),
    ("L3", "3", "4", 0.3660, 0.1864, 320.0, False),
    ("L4", "4", "5", 0.3811, 0.1941, 320.0, False),
    ("L5", "5", "6", 0.8190, 0.7070, 320.0, False),
    ("L6", "6", "7", 0.1872, 0.6188, 220.0, False),
    ("L7", "7", "8", 0.7114, 0.2351, 220.0, False),
    ("L8", "8", "9", 1.0300, 0.7400, 200.0, False),
    ("L9", "9", "10", 1.0440, 0.7400, 200.0, False),
    ("L10", "10", "11", 0.1966, 0.0650, 180.0, False),
    ("L11", "11", "12", 0.3744, 0.1238, 180.0, False),
    ("L12", "12", "13", 1.4680, 1.1550, 160.0, False),
    ("L13", "13", "14", 0.5416, 0.7129, 160.0, False),
    ("L14", "14", "15", 0.5910, 0.5260, 150.0, False),
    ("L15", "15", "16", 0.7463, 0.5450, 150.0, False),
    ("L16", "16", "17", 1.2890, 1.7210, 150.0, False),
    ("L17", "17", "18", 0.7320, 0.5740, 150.0, False),
    ("L18", "2", "19", 0.1640, 0.1565, 220.0, False),
    ("L19", "19", "20", 1.5042, 1.3554, 180.0, False),
    ("L20", "20", "21", 0.4095, 0.4784, 180.0, False),
    ("L21", "21", "22", 0.7089, 0.9373, 160.0, False),
    ("L22", "3", "23", 0.4512, 0.3083, 250.0, False),
    ("L23", "23", "24", 0.8980, 0.7091, 220.0, False),
    ("L24", "24", "25", 0.8960, 0.7011, 180.0, False),
    ("L25", "6", "26", 0.2030, 0.1034, 240.0, False),
    ("L26", "26", "27", 0.2842, 0.1447, 240.0, False),
    ("L27", "27", "28", 1.0590, 0.9337, 220.0, False),
    ("L28", "28", "29", 0.8042, 0.7006, 200.0, False),
    ("L29", "29", "30", 0.5075, 0.2585, 200.0, False),
    ("L30", "30", "31", 0.9744, 0.9630, 180.0, False),
    ("L31", "31", "32", 0.3105, 0.3619, 160.0, False),
    ("L32", "32", "33", 0.3410, 0.5302, 160.0, False),
    # 5 normally-open tie switches
    ("T1", "8", "21", 2.0000, 2.0000, 220.0, True),
    ("T2", "9", "15", 2.0000, 2.0000, 200.0, True),
    ("T3", "12", "22", 2.0000, 2.0000, 200.0, True),
    ("T4", "18", "33", 0.5000, 0.5000, 220.0, True),
    ("T5", "25", "29", 0.5000, 0.5000, 240.0, True),
]

_IEEE33_LOADS_KW_KVAR: dict[str, tuple[float, float]] = {
    "2": (100.0, 60.0),
    "3": (90.0, 40.0),
    "4": (120.0, 80.0),
    "5": (60.0, 30.0),
    "6": (60.0, 20.0),
    "7": (200.0, 100.0),
    "8": (200.0, 100.0),
    "9": (60.0, 20.0),
    "10": (60.0, 20.0),
    "11": (45.0, 30.0),
    "12": (60.0, 35.0),
    "13": (60.0, 35.0),
    "14": (120.0, 80.0),
    "15": (60.0, 10.0),
    "16": (60.0, 20.0),
    "17": (60.0, 20.0),
    "18": (90.0, 40.0),
    "19": (90.0, 40.0),
    "20": (90.0, 40.0),
    "21": (90.0, 40.0),
    "22": (90.0, 40.0),
    "23": (90.0, 50.0),
    "24": (420.0, 200.0),
    "25": (420.0, 200.0),
    "26": (60.0, 25.0),
    "27": (60.0, 25.0),
    "28": (60.0, 20.0),
    "29": (120.0, 70.0),
    "30": (200.0, 600.0),
    "31": (150.0, 70.0),
    "32": (210.0, 100.0),
    "33": (60.0, 40.0),
}

_IEEE33_POSITIONS: dict[str, tuple[int, int]] = {
    "1": (40, 240),
    "2": (160, 240),
    "3": (280, 240),
    "4": (400, 240),
    "5": (520, 240),
    "6": (640, 240),
    "7": (760, 240),
    "8": (880, 240),
    "9": (1000, 240),
    "10": (1120, 240),
    "11": (1240, 240),
    "12": (1360, 240),
    "13": (1480, 240),
    "14": (1600, 240),
    "15": (1720, 240),
    "16": (1840, 240),
    "17": (1960, 240),
    "18": (2080, 240),
    "19": (220, 100),
    "20": (420, 100),
    "21": (680, 100),
    "22": (1100, 100),
    "23": (350, 380),
    "24": (520, 380),
    "25": (720, 380),
    "26": (720, 500),
    "27": (880, 500),
    "28": (1040, 500),
    "29": (1200, 500),
    "30": (1380, 500),
    "31": (1560, 500),
    "32": (1760, 500),
    "33": (1960, 500),
}

# ---------------------------------------------------------------------------
# IEEE 13-Bus Data (Kersting 1991 / IEEE PES Benchmark)
# ---------------------------------------------------------------------------
_IEEE13_POSITIONS: dict[str, tuple[int, int]] = {
    "sourcebus": (40, 240),
    "650": (180, 240),
    "rg60": (320, 240),
    "632": (480, 240),
    "633": (480, 110),
    "634": (640, 110),
    "645": (320, 110),
    "646": (170, 110),
    "670": (640, 240),
    "671": (800, 240),
    "680": (800, 410),
    "684": (640, 390),
    "611": (480, 390),
    "652": (640, 510),
    "692": (960, 240),
    "675": (1120, 240),
}

_IEEE13_BRANCHES_META: list[dict[str, Any]] = [
    {
        "branch_id": "Sub",
        "dss_element": "Transformer.Sub",
        "kind": "Transformer",
        "from_bus": "sourcebus",
        "to_bus": "650",
        "phases": ["A", "B", "C"],
        "length_km": 0.05,
        "r_total_ohm": 0.0346,
        "x_total_ohm": 0.2769,
        "norm_amps": 30.0,
        "normally_open": False,
        "faultable": False,
    },
    {
        "branch_id": "Reg1",
        "dss_element": "Transformer.Reg1A",
        "kind": "Transformer",
        "from_bus": "650",
        "to_bus": "rg60",
        "phases": ["A", "B", "C"],
        "length_km": 0.02,
        "r_total_ohm": 0.001,
        "x_total_ohm": 0.002,
        "norm_amps": 750.0,
        "normally_open": False,
        "faultable": False,
    },
    {
        "branch_id": "650632",
        "dss_element": "Line.650632",
        "kind": "Line",
        "from_bus": "rg60",
        "to_bus": "632",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": "mtx601",
        "length_ft": 2000.0,
        "length_km": 2000.0 * FT_TO_KM,
        "r_total_ohm": 0.3465 * (2000.0 / 5280.0),
        "x_total_ohm": 1.0179 * (2000.0 / 5280.0),
        "norm_amps": 730.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "632670",
        "dss_element": "Line.632670",
        "kind": "Line",
        "from_bus": "632",
        "to_bus": "670",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": "mtx601",
        "length_ft": 667.0,
        "length_km": 667.0 * FT_TO_KM,
        "r_total_ohm": 0.3465 * (667.0 / 5280.0),
        "x_total_ohm": 1.0179 * (667.0 / 5280.0),
        "norm_amps": 730.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "670671",
        "dss_element": "Line.670671",
        "kind": "Line",
        "from_bus": "670",
        "to_bus": "671",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": "mtx601",
        "length_ft": 1333.0,
        "length_km": 1333.0 * FT_TO_KM,
        "r_total_ohm": 0.3465 * (1333.0 / 5280.0),
        "x_total_ohm": 1.0179 * (1333.0 / 5280.0),
        "norm_amps": 730.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "671680",
        "dss_element": "Line.671680",
        "kind": "Line",
        "from_bus": "671",
        "to_bus": "680",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": "mtx601",
        "length_ft": 1000.0,
        "length_km": 1000.0 * FT_TO_KM,
        "r_total_ohm": 0.3465 * (1000.0 / 5280.0),
        "x_total_ohm": 1.0179 * (1000.0 / 5280.0),
        "norm_amps": 730.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "632633",
        "dss_element": "Line.632633",
        "kind": "Line",
        "from_bus": "632",
        "to_bus": "633",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": "mtx602",
        "length_ft": 500.0,
        "length_km": 500.0 * FT_TO_KM,
        "r_total_ohm": 0.7526 * (500.0 / 5280.0),
        "x_total_ohm": 1.1814 * (500.0 / 5280.0),
        "norm_amps": 340.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "XFM1",
        "dss_element": "Transformer.XFM1",
        "kind": "Transformer",
        "from_bus": "633",
        "to_bus": "634",
        "phases": ["A", "B", "C"],
        "length_km": 0.02,
        "r_total_ohm": 0.380,
        "x_total_ohm": 0.692,
        "norm_amps": 95.0,
        "normally_open": False,
        "faultable": False,
    },
    {
        "branch_id": "632645",
        "dss_element": "Line.632645",
        "kind": "Line",
        "from_bus": "632",
        "to_bus": "645",
        "phases": ["B", "C"],
        "dss_phases": ".3.2",
        "linecode": "mtx603",
        "length_ft": 500.0,
        "length_km": 500.0 * FT_TO_KM,
        "r_total_ohm": 1.3294 * (500.0 / 5280.0),
        "x_total_ohm": 1.3471 * (500.0 / 5280.0),
        "norm_amps": 230.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "645646",
        "dss_element": "Line.645646",
        "kind": "Line",
        "from_bus": "645",
        "to_bus": "646",
        "phases": ["B", "C"],
        "dss_phases": ".3.2",
        "linecode": "mtx603",
        "length_ft": 300.0,
        "length_km": 300.0 * FT_TO_KM,
        "r_total_ohm": 1.3294 * (300.0 / 5280.0),
        "x_total_ohm": 1.3471 * (300.0 / 5280.0),
        "norm_amps": 230.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "671692",
        "dss_element": "Line.671692",
        "kind": "Switch",
        "from_bus": "671",
        "to_bus": "692",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": None,
        "length_ft": 5.0,
        "length_km": 0.002,
        "r_total_ohm": 0.0001,
        "x_total_ohm": 0.0001,
        "norm_amps": 600.0,
        "normally_open": False,
        "faultable": False,
    },
    {
        "branch_id": "692675",
        "dss_element": "Line.692675",
        "kind": "Line",
        "from_bus": "692",
        "to_bus": "675",
        "phases": ["A", "B", "C"],
        "dss_phases": ".1.2.3",
        "linecode": "mtx606",
        "length_ft": 500.0,
        "length_km": 500.0 * FT_TO_KM,
        "r_total_ohm": 0.7982 * (500.0 / 5280.0),
        "x_total_ohm": 0.4463 * (500.0 / 5280.0),
        "norm_amps": 260.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "671684",
        "dss_element": "Line.671684",
        "kind": "Line",
        "from_bus": "671",
        "to_bus": "684",
        "phases": ["A", "C"],
        "dss_phases": ".1.3",
        "linecode": "mtx604",
        "length_ft": 300.0,
        "length_km": 300.0 * FT_TO_KM,
        "r_total_ohm": 1.3238 * (300.0 / 5280.0),
        "x_total_ohm": 1.3569 * (300.0 / 5280.0),
        "norm_amps": 230.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "684611",
        "dss_element": "Line.684611",
        "kind": "Line",
        "from_bus": "684",
        "to_bus": "611",
        "phases": ["C"],
        "dss_phases": ".3",
        "linecode": "mtx605",
        "length_ft": 300.0,
        "length_km": 300.0 * FT_TO_KM,
        "r_total_ohm": 1.3292 * (300.0 / 5280.0),
        "x_total_ohm": 1.3475 * (300.0 / 5280.0),
        "norm_amps": 230.0,
        "normally_open": False,
        "faultable": True,
    },
    {
        "branch_id": "684652",
        "dss_element": "Line.684652",
        "kind": "Line",
        "from_bus": "684",
        "to_bus": "652",
        "phases": ["A"],
        "dss_phases": ".1",
        "linecode": "mtx607",
        "length_ft": 800.0,
        "length_km": 800.0 * FT_TO_KM,
        "r_total_ohm": 1.3425 * (800.0 / 5280.0),
        "x_total_ohm": 0.5124 * (800.0 / 5280.0),
        "norm_amps": 165.0,
        "normally_open": False,
        "faultable": True,
    },
]


def _build_ieee33_meta() -> dict[str, Any]:
    buses = []
    for i in range(1, 34):
        bid = str(i)
        x, y = _IEEE33_POSITIONS[bid]
        buses.append(
            {
                "bus_id": bid,
                "is_source": bid == "1",
                "base_kv_ll": 12.66,
                "base_kv_ln": 12.66 / math.sqrt(3.0),
                "phases": ["A", "B", "C"],
                "x": x,
                "y": y,
            }
        )

    branches = []
    ties = []
    for br_id, u, v, r_ohm, x_ohm, norm_amps, is_tie in _IEEE33_BRANCHES_RAW:
        # Derive consistent physical route length from typical ~0.35 ohm/km conductor
        # while keeping total R_ohm and X_ohm identical in OpenDSS.
        len_km = round(max(0.25, r_ohm / 0.35), 4)
        entry = {
            "branch_id": br_id,
            "dss_element": f"Line.{br_id}",
            "kind": "TieSwitch" if is_tie else "Line",
            "from_bus": u,
            "to_bus": v,
            "phases": ["A", "B", "C"],
            "length_km": len_km,
            "r_total_ohm": r_ohm,
            "x_total_ohm": x_ohm,
            "norm_amps": norm_amps,
            "normally_open": is_tie,
            "faultable": not is_tie,
        }
        branches.append(entry)
        if is_tie:
            ties.append(entry)

    return {
        "id": "ieee33",
        "name": "IEEE 33-Bus Distribution Feeder",
        "description": "Baran & Wu (1989) 12.66 kV radial distribution system with 5 normally-open tie switches",
        "base_kv_ll": 12.66,
        "base_kv_ln": 12.66 / math.sqrt(3.0),
        "source_bus": "1",
        "bus_count": len(buses),
        "branch_count": len(branches),
        "buses": buses,
        "branches": branches,
        "tie_switches": ties,
        "default_sensors": ["1", "6", "14", "21", "25", "31"],
        "supports_restoration": True,
        "limitations": (
            "Baran & Wu defines lumped branch R and X in Ohms without route distances; "
            "nominal line lengths are scaled consistently from conductor resistance while "
            "preserving exact total branch impedance R + jX in OpenDSS."
        ),
    }


def _build_ieee13_meta() -> dict[str, Any]:
    bus_kv_map = {
        "sourcebus": 115.0,
        "650": 4.16,
        "rg60": 4.16,
        "632": 4.16,
        "633": 4.16,
        "634": 0.48,
        "645": 4.16,
        "646": 4.16,
        "670": 4.16,
        "671": 4.16,
        "680": 4.16,
        "684": 4.16,
        "611": 4.16,
        "652": 4.16,
        "692": 4.16,
        "675": 4.16,
    }
    bus_phases_map = {
        "sourcebus": ["A", "B", "C"],
        "650": ["A", "B", "C"],
        "rg60": ["A", "B", "C"],
        "632": ["A", "B", "C"],
        "633": ["A", "B", "C"],
        "634": ["A", "B", "C"],
        "645": ["B", "C"],
        "646": ["B", "C"],
        "670": ["A", "B", "C"],
        "671": ["A", "B", "C"],
        "680": ["A", "B", "C"],
        "684": ["A", "C"],
        "611": ["C"],
        "652": ["A"],
        "692": ["A", "B", "C"],
        "675": ["A", "B", "C"],
    }
    buses = []
    for bid, (x, y) in _IEEE13_POSITIONS.items():
        kv_ll = bus_kv_map[bid]
        buses.append(
            {
                "bus_id": bid,
                "is_source": bid == "sourcebus",
                "base_kv_ll": kv_ll,
                "base_kv_ln": kv_ll / math.sqrt(3.0),
                "phases": bus_phases_map[bid],
                "x": x,
                "y": y,
            }
        )

    return {
        "id": "ieee13",
        "name": "IEEE 13-Bus Unbalanced Test Feeder",
        "description": "IEEE PES unbalanced 4.16 kV / 0.48 kV feeder with regulator, capacitors, and single/two-phase laterals",
        "base_kv_ll": 4.16,
        "base_kv_ln": 4.16 / math.sqrt(3.0),
        "source_bus": "sourcebus",
        "bus_count": len(buses),
        "branch_count": len(_IEEE13_BRANCHES_META),
        "buses": buses,
        "branches": [dict(b) for b in _IEEE13_BRANCHES_META],
        "tie_switches": [],
        "default_sensors": ["rg60", "632", "671", "675"],
        "supports_restoration": False,
        "limitations": (
            "Purely radial feeder with unbalanced 1-phase/2-phase laterals and no alternative "
            "tie-switch supply paths; isolating a branch de-energizes all downstream buses."
        ),
    }


_NETWORK_BUILDERS = {
    "ieee33": _build_ieee33_meta,
    "ieee13": _build_ieee13_meta,
}


def get_network_catalog() -> list[dict[str, Any]]:
    """Return metadata definitions for all supported distribution networks."""
    return [_NETWORK_BUILDERS[k]() for k in ("ieee33", "ieee13")]


def get_network_definition(network_id: str) -> dict[str, Any]:
    """Return network definition dict or raise ValueError for unknown ID."""
    key = (network_id or "").strip().lower()
    if key not in _NETWORK_BUILDERS:
        raise ValueError(
            f"Unsupported network_id '{network_id}'. Supported networks: {list(_NETWORK_BUILDERS.keys())}."
        )
    return _NETWORK_BUILDERS[key]()


def _ensure_opendss() -> None:
    if not OPENDSS_AVAILABLE or dss is None:
        raise RuntimeError(
            "OpenDSSDirect (opendssdirect.py) is unavailable: "
            f"{OPENDSS_IMPORT_ERROR}. Install via `pip install opendssdirect.py`."
        )


def build_circuit(
    network_id: str,
    load_multiplier: float = 1.0,
    open_branches: set[str] | None = None,
    closed_ties: set[str] | None = None,
    split_branch: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build the OpenDSS circuit deterministically inside DSS_LOCK.

    Parameters
    ----------
    network_id:
        "ieee33" or "ieee13".
    load_multiplier:
        Global load scaling factor (e.g. 0.5 to 1.5).
    open_branches:
        Set of normally-closed branch_ids to open (for isolation / reconfiguration).
    closed_ties:
        Set of normally-open tie switch branch_ids to close.
    split_branch:
        Optional {"branch_id": str, "alpha": float} to insert an internal
        `_fault_node` along a Line branch at fractional position `alpha`.
    """
    _ensure_opendss()
    if load_multiplier <= 0:
        raise ValueError("load_multiplier must be positive.")

    open_set = set(open_branches or set())
    closed_ties_set = set(closed_ties or set())
    meta = get_network_definition(network_id)

    split_id = split_branch.get("branch_id") if split_branch else None
    split_alpha = float(split_branch.get("alpha", 0.5)) if split_branch else 0.5
    if split_branch and not (0.0 < split_alpha < 1.0):
        raise ValueError("split_branch alpha must strictly satisfy 0 < alpha < 1.")

    with DSS_LOCK:
        dss.Text.Command("ClearAll")

        if meta["id"] == "ieee33":
            _compile_ieee33(load_multiplier, open_set, closed_ties_set, split_id, split_alpha)
        else:
            _compile_ieee13(load_multiplier, open_set, split_id, split_alpha)

        dss.Text.Command("CalcVoltageBases")

    return meta


def _compile_ieee33(
    load_multiplier: float,
    open_set: set[str],
    closed_ties_set: set[str],
    split_id: str | None,
    split_alpha: float,
) -> None:
    # Realistic 12.66 kV substation short-circuit capacity (350 MVA 3-ph, 300 MVA 1-ph, X/R=10)
    # Keeps normal Bus 1 at ~0.999 pu while generating realistic 1-14 kA fault currents.
    dss.Text.Command(
        "New Circuit.ieee33 basekv=12.66 pu=1.000 phases=3 bus1=1 "
        "MVAsc3=1000 MVAsc1=900 X1R1=10 X0R0=10"
    )

    for br_id, u, v, r_ohm, x_ohm, norm_amps, is_tie in _IEEE33_BRANCHES_RAW:
        is_open = (br_id in open_set) or (is_tie and br_id not in closed_ties_set)
        len_km = round(max(0.25, r_ohm / 0.35), 4)
        r1_per_km = r_ohm / len_km
        x1_per_km = x_ohm / len_km
        r0_per_km = 3.0 * r1_per_km
        x0_per_km = 3.0 * x1_per_km

        if split_id == br_id and not is_open:
            l1 = len_km * split_alpha
            l2 = len_km * (1.0 - split_alpha)
            dss.Text.Command(
                f"New Line.{br_id}_seg1 bus1={u} bus2=_fault_node phases=3 "
                f"r1={r1_per_km:.8f} x1={x1_per_km:.8f} r0={r0_per_km:.8f} x0={x0_per_km:.8f} "
                f"c1=0 c0=0 length={l1:.6f} units=km normamps={norm_amps}"
            )
            dss.Text.Command(
                f"New Line.{br_id}_seg2 bus1=_fault_node bus2={v} phases=3 "
                f"r1={r1_per_km:.8f} x1={x1_per_km:.8f} r0={r0_per_km:.8f} x0={x0_per_km:.8f} "
                f"c1=0 c0=0 length={l2:.6f} units=km normamps={norm_amps}"
            )
        else:
            enabled = "false" if is_open else "true"
            dss.Text.Command(
                f"New Line.{br_id} bus1={u} bus2={v} phases=3 "
                f"r1={r1_per_km:.8f} x1={x1_per_km:.8f} r0={r0_per_km:.8f} x0={x0_per_km:.8f} "
                f"c1=0 c0=0 length={len_km:.6f} units=km normamps={norm_amps} enabled={enabled}"
            )

    for bus_id, (kw, kvar) in _IEEE33_LOADS_KW_KVAR.items():
        dss.Text.Command(
            f"New Load.Ld{bus_id} bus1={bus_id} phases=3 kv=12.66 "
            f"kw={kw * load_multiplier:.4f} kvar={kvar * load_multiplier:.4f} "
            f"vminpu=0.70 vmaxpu=1.30"
        )

    dss.Text.Command("Set VoltageBases=[12.66]")


def _compile_ieee13(
    load_multiplier: float,
    open_set: set[str],
    split_id: str | None,
    split_alpha: float,
) -> None:
    dss.Text.Command(
        "New Circuit.IEEE13Nodeckt basekv=115 pu=1.0001 phases=3 bus1=SourceBus "
        "Angle=30 MVAsc3=20000 MVAsc1=21000"
    )
    dss.Text.Command(
        "New Transformer.Sub Phases=3 Windings=2 XHL=8 "
        "wdg=1 bus=SourceBus conn=delta kv=115 kva=5000 %r=0.5 "
        "wdg=2 bus=650 conn=wye kv=4.16 kva=5000 %r=0.5"
    )

    # Three single-phase voltage regulators (650 -> rg60)
    reg_enabled = "false" if "Reg1" in open_set else "true"
    for ph_idx, ph_lbl in ((1, "A"), (2, "B"), (3, "C")):
        dss.Text.Command(
            f"New Transformer.Reg1{ph_lbl} phases=1 bank=reg1 XHL=0.01 kVAs=[1666 1666] "
            f"buses=[650.{ph_idx} RG60.{ph_idx}] kVs=[2.4018 2.4018] %LoadLoss=0.01 enabled={reg_enabled}"
        )
        dss.Text.Command(
            f"New regcontrol.Reg1{ph_lbl} transformer=Reg1{ph_lbl} winding=2 "
            f"vreg=122 band=2 ptratio=20 ctprim=700 R=3 X=9 enabled={reg_enabled}"
        )

    # Linecodes (Kersting IEEE 13-bus impedance matrices)
    dss.Text.Command(
        "New Linecode.mtx601 nphases=3 BaseFreq=60 "
        "rmatrix=(0.3465 | 0.1560 0.3375 | 0.1580 0.1535 0.3414) "
        "xmatrix=(1.0179 | 0.5017 1.0478 | 0.4236 0.3849 1.0348) "
        "cmatrix=(6.2998 | -1.9958 5.9597 | -1.2595 -0.7417 5.6386) units=mi"
    )
    dss.Text.Command(
        "New Linecode.mtx602 nphases=3 BaseFreq=60 "
        "rmatrix=(0.7526 | 0.1580 0.7475 | 0.1560 0.1535 0.7436) "
        "xmatrix=(1.1814 | 0.4236 1.1983 | 0.5017 0.3849 1.2112) "
        "cmatrix=(5.6990 | -1.0817 5.1795 | -1.6905 -0.6588 5.4246) units=mi"
    )
    dss.Text.Command(
        "New Linecode.mtx603 nphases=2 BaseFreq=60 "
        "rmatrix=(1.3294 | 0.2066 1.3238) "
        "xmatrix=(1.3471 | 0.4591 1.3569) "
        "cmatrix=(4.7097 | -0.8999 4.6658) units=mi"
    )
    dss.Text.Command(
        "New Linecode.mtx604 nphases=2 BaseFreq=60 "
        "rmatrix=(1.3238 | 0.2066 1.3294) "
        "xmatrix=(1.3569 | 0.4591 1.3471) "
        "cmatrix=(4.6658 | -0.8999 4.7097) units=mi"
    )
    dss.Text.Command(
        "New Linecode.mtx605 nphases=1 BaseFreq=60 "
        "rmatrix=(1.3292) xmatrix=(1.3475) cmatrix=(4.5193) units=mi"
    )
    dss.Text.Command(
        "New Linecode.mtx606 nphases=3 BaseFreq=60 "
        "rmatrix=(0.7982 | 0.3192 0.7891 | 0.2849 0.3192 0.7982) "
        "xmatrix=(0.4463 | 0.0328 0.4041 | -0.0143 0.0328 0.4463) "
        "cmatrix=(96.8897 | 0 96.8897 | 0 0 96.8897) units=mi"
    )
    dss.Text.Command(
        "New Linecode.mtx607 nphases=1 BaseFreq=60 "
        "rmatrix=(1.3425) xmatrix=(0.5124) cmatrix=(88.9912) units=mi"
    )

    for br in _IEEE13_BRANCHES_META:
        if br["kind"] == "Transformer":
            continue
        br_id = br["branch_id"]
        is_open = br_id in open_set
        enabled = "false" if is_open else "true"
        dss_ph = br["dss_phases"]
        nph = len(br["phases"])
        norm_amps = br["norm_amps"]

        if br["kind"] == "Switch":
            dss.Text.Command(
                f"New Line.{br_id} Phases={nph} Bus1={br['from_bus']}{dss_ph} "
                f"Bus2={br['to_bus']}{dss_ph} Switch=y r1=0.0001 r0=0.0001 "
                f"x1=0.000 x0=0.000 c1=0.000 c0=0.000 normamps={norm_amps} enabled={enabled}"
            )
            continue

        linecode = br["linecode"]
        length_ft = br["length_ft"]
        if split_id == br_id and not is_open:
            l1 = length_ft * split_alpha
            l2 = length_ft * (1.0 - split_alpha)
            dss.Text.Command(
                f"New Line.{br_id}_seg1 Phases={nph} Bus1={br['from_bus']}{dss_ph} "
                f"Bus2=_fault_node{dss_ph} LineCode={linecode} Length={l1:.4f} units=ft normamps={norm_amps}"
            )
            dss.Text.Command(
                f"New Line.{br_id}_seg2 Phases={nph} Bus1=_fault_node{dss_ph} "
                f"Bus2={br['to_bus']}{dss_ph} LineCode={linecode} Length={l2:.4f} units=ft normamps={norm_amps}"
            )
        else:
            dss.Text.Command(
                f"New Line.{br_id} Phases={nph} Bus1={br['from_bus']}{dss_ph} "
                f"Bus2={br['to_bus']}{dss_ph} LineCode={linecode} Length={length_ft:.4f} "
                f"units=ft normamps={norm_amps} enabled={enabled}"
            )

    xfm1_enabled = "false" if "XFM1" in open_set else "true"
    dss.Text.Command(
        f"New Transformer.XFM1 Phases=3 Windings=2 XHL=2 "
        f"wdg=1 bus=633 conn=Wye kv=4.16 kva=500 %r=0.55 "
        f"wdg=2 bus=634 conn=Wye kv=0.480 kva=500 %r=0.55 enabled={xfm1_enabled}"
    )

    # Shunt Capacitors
    dss.Text.Command("New Capacitor.Cap1 Bus1=675 phases=3 kVAR=600 kV=4.16")
    dss.Text.Command("New Capacitor.Cap2 Bus1=611.3 phases=1 kVAR=100 kV=2.4018")

    # Spot & Lumped Distributed Loads (scaled by load_multiplier)
    loads_spec = [
        ("671", "671.1.2.3", 3, "Delta", 1, 4.16, 1155.0, 660.0),
        ("634a", "634.1", 1, "Wye", 1, 0.2771, 160.0, 110.0),
        ("634b", "634.2", 1, "Wye", 1, 0.2771, 120.0, 90.0),
        ("634c", "634.3", 1, "Wye", 1, 0.2771, 120.0, 90.0),
        ("645", "645.2", 1, "Wye", 1, 2.4018, 170.0, 125.0),
        ("646", "646.2.3", 1, "Delta", 2, 4.16, 230.0, 132.0),
        ("692", "692.3.1", 1, "Delta", 5, 4.16, 170.0, 151.0),
        ("675a", "675.1", 1, "Wye", 1, 2.4018, 485.0, 190.0),
        ("675b", "675.2", 1, "Wye", 1, 2.4018, 68.0, 60.0),
        ("675c", "675.3", 1, "Wye", 1, 2.4018, 290.0, 212.0),
        ("611", "611.3", 1, "Wye", 5, 2.4018, 170.0, 80.0),
        ("652", "652.1", 1, "Wye", 2, 2.4018, 128.0, 86.0),
        ("670a", "670.1", 1, "Wye", 1, 2.4018, 17.0, 10.0),
        ("670b", "670.2", 1, "Wye", 1, 2.4018, 66.0, 38.0),
        ("670c", "670.3", 1, "Wye", 1, 2.4018, 117.0, 68.0),
    ]
    for name, bus_conn, nph, conn, model, kv, kw, kvar in loads_spec:
        dss.Text.Command(
            f"New Load.{name} Bus1={bus_conn} Phases={nph} Conn={conn} Model={model} "
            f"kV={kv} kW={kw * load_multiplier:.4f} kvar={kvar * load_multiplier:.4f} "
            f"vminpu=0.70 vmaxpu=1.30"
        )

    dss.Text.Command("Set VoltageBases=[115, 4.16, 0.48]")


def build_networkx_graph(
    network_id: str,
    open_branches: set[str] | None = None,
    closed_ties: set[str] | None = None,
) -> nx.Graph:
    """Build an undirected NetworkX graph of currently closed branches."""
    meta = get_network_definition(network_id)
    open_set = set(open_branches or set())
    closed_ties_set = set(closed_ties or set())

    g = nx.Graph()
    for bus in meta["buses"]:
        g.add_node(bus["bus_id"], **bus)

    for br in meta["branches"]:
        is_open = (br["branch_id"] in open_set) or (
            br["normally_open"] and br["branch_id"] not in closed_ties_set
        )
        if not is_open:
            z_mag = math.hypot(br["r_total_ohm"], br["x_total_ohm"])
            g.add_edge(
                br["from_bus"],
                br["to_bus"],
                branch_id=br["branch_id"],
                length_km=max(0.001, float(br["length_km"])),
                z_ohm=max(0.0001, z_mag),
                data=br,
            )
    return g


def compute_fault_point_distance_km(
    network_id: str,
    branch_a: str,
    alpha_a: float,
    branch_b: str,
    alpha_b: float,
) -> tuple[float, int]:
    """Compute shortest tree-path distance (km) and hop error between two fault coordinates."""
    meta = get_network_definition(network_id)
    br_map = {b["branch_id"]: b for b in meta["branches"]}
    if branch_a not in br_map or branch_b not in br_map:
        raise ValueError(f"Unknown branch ID in distance calculation: {branch_a}, {branch_b}")

    if branch_a == branch_b:
        dist = abs(alpha_a - alpha_b) * float(br_map[branch_a]["length_km"])
        return round(dist, 5), 0

    g = build_networkx_graph(network_id)
    ba = br_map[branch_a]
    bb = br_map[branch_b]
    len_a = float(ba["length_km"])
    len_b = float(bb["length_km"])

    # Evaluate the 4 endpoint pairs (u_a/v_a -> u_b/v_b) and pick minimum route length
    endpoints_a = [(ba["from_bus"], alpha_a * len_a), (ba["to_bus"], (1.0 - alpha_a) * len_a)]
    endpoints_b = [(bb["from_bus"], alpha_b * len_b), (bb["to_bus"], (1.0 - alpha_b) * len_b)]

    best_dist = float("inf")
    best_hops = 999
    for node_a, d_a in endpoints_a:
        for node_b, d_b in endpoints_b:
            try:
                path_len = nx.shortest_path_length(g, node_a, node_b, weight="length_km")
                hops = nx.shortest_path_length(g, node_a, node_b)
                total = d_a + float(path_len) + d_b
                if total < best_dist:
                    best_dist = total
                    best_hops = int(hops) + 1
            except nx.NetworkXNoPath:
                continue

    if math.isinf(best_dist):
        return 99.9, 99
    return round(best_dist, 5), best_hops
