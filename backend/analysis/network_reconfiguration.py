"""Fault isolation and service restoration (FLISR) via tie-switch reconfiguration."""

from __future__ import annotations

import itertools
from typing import Any

import networkx as nx

from simulation.load_flow import run_load_flow
from simulation.network_model import build_networkx_graph, get_network_definition


def evaluate_network_reconfiguration(
    network_id: str,
    faulted_branch_id: str,
    load_multiplier: float = 1.0,
) -> dict[str, Any]:
    """Isolate `faulted_branch_id`, test radial tie-switch paths, and verify OpenDSS limits."""
    meta = get_network_definition(network_id)
    br_map = {b["branch_id"]: b for b in meta["branches"]}

    if faulted_branch_id not in br_map:
        raise ValueError(
            f"Unknown faulted_branch_id '{faulted_branch_id}' for network '{network_id}'."
        )
    fault_br = br_map[faulted_branch_id]
    if fault_br["normally_open"]:
        raise ValueError(
            f"Branch '{faulted_branch_id}' is a normally-open tie switch, not a sectionalizable feeder line."
        )

    src_bus = meta["source_bus"]
    pre_lf = run_load_flow(
        network_id=network_id,
        load_multiplier=load_multiplier,
        save_csv=False,
    )
    losses_before = pre_lf["summary"]["total_loss_kw"]

    # Graph with faulted branch isolated and all tie switches open
    open_set = {faulted_branch_id}
    g_isolated = build_networkx_graph(network_id, open_branches=open_set, closed_ties=set())
    upstream_nodes = set(nx.node_connected_component(g_isolated, src_bus))
    all_non_source = {b["bus_id"] for b in meta["buses"] if not b["is_source"]}
    isolated_downstream = sorted(all_non_source - upstream_nodes)

    tie_switches = [b for b in meta["branches"] if b["normally_open"]]

    def _compute_load_split(lf_res: dict[str, Any]) -> tuple[list[str], list[str], float, float]:
        energized_b = []
        unrestored_b = []
        restored_kw = 0.0
        unrestored_kw = 0.0
        pre_bus_load = {b["bus_id"]: b["load_kw"] for b in pre_lf["buses"]}
        for b in lf_res["buses"]:
            if b["is_source"]:
                continue
            if b["energized"]:
                energized_b.append(b["bus_id"])
                restored_kw += b["load_kw"]
            else:
                unrestored_b.append(b["bus_id"])
                unrestored_kw += pre_bus_load.get(b["bus_id"], 0.0)
        return energized_b, unrestored_b, round(restored_kw, 3), round(unrestored_kw, 3)

    # Case 1: Purely radial network without tie switches OR zero isolated downstream buses
    if not tie_switches or not isolated_downstream:
        post_lf = run_load_flow(
            network_id=network_id,
            load_multiplier=load_multiplier,
            open_branches=open_set,
            closed_ties=set(),
            save_csv=False,
        )
        restored_b, unrestored_b, restored_kw, unrestored_kw = _compute_load_split(post_lf)
        explanation = (
            f"Feeder '{meta['name']}' is purely radial and has no normally-open tie switches or "
            f"alternate supply interconnections. Isolating '{faulted_branch_id}' keeps {len(restored_b)} "
            f"upstream buses energized ({restored_kw:.1f} kW), while {len(unrestored_b)} downstream "
            f"bus(es) ({unrestored_kw:.1f} kW) cannot be backfed without an alternate feeder source."
            if not tie_switches
            else f"Isolating '{faulted_branch_id}' does not leave any unserved downstream buses."
        )
        all_open = sorted(open_set | {t["branch_id"] for t in tie_switches})
        return {
            "network_id": meta["id"],
            "faulted_branch_id": faulted_branch_id,
            "restoration_supported": False,
            "radiality_preserved": True,
            "constraints_satisfied": post_lf["converged"] and post_lf["summary"]["overloaded_branches_count"] == 0,
            "switching_operations": [
                {
                    "action": "OPEN",
                    "branch_id": faulted_branch_id,
                    "from_bus": fault_br["from_bus"],
                    "to_bus": fault_br["to_bus"],
                }
            ],
            "open_branches": all_open,
            "closed_ties": [],
            "restored_buses": restored_b,
            "downstream_restored_buses": [],
            "unrestored_buses": unrestored_b,
            "restored_load_kw": restored_kw,
            "unrestored_load_kw": unrestored_kw,
            "losses_before_kw": round(losses_before, 3),
            "losses_after_kw": round(post_lf["summary"]["total_loss_kw"], 3),
            "min_voltage_after_pu": round(post_lf["summary"]["min_bus_voltage_pu"], 6),
            "pre_reconfig_loadflow": pre_lf,
            "post_reconfig_loadflow": post_lf,
            "engineering_explanation": explanation,
        }

    # Case 2: Evaluate valid radial tie-switch closures (1 tie or 2 ties)
    tie_ids = [t["branch_id"] for t in tie_switches]
    candidate_tie_sets: list[tuple[str, ...]] = [(t,) for t in tie_ids]
    if len(tie_ids) >= 2:
        candidate_tie_sets.extend(itertools.combinations(tie_ids, 2))

    best_candidate: dict[str, Any] | None = None
    best_rank: tuple[float, int, float] | None = None

    for t_combo in candidate_tie_sets:
        t_set = set(t_combo)
        g_trial = build_networkx_graph(network_id, open_branches=open_set, closed_ties=t_set)

        # Check radiality on the energized substation component (must be a tree!)
        comp = nx.node_connected_component(g_trial, src_bus)
        sub_g = g_trial.subgraph(comp)
        if sub_g.number_of_edges() != sub_g.number_of_nodes() - 1:
            continue  # Loop formed! Violates radial protection coordination

        # Check if at least one isolated downstream bus is reconnected to source
        reconnected = [b for b in isolated_downstream if b in comp]
        if not reconnected:
            continue

        # Solve real OpenDSS AC load-flow on candidate switching state
        post_lf = run_load_flow(
            network_id=network_id,
            load_multiplier=load_multiplier,
            open_branches=open_set,
            closed_ties=t_set,
            save_csv=False,
        )
        if not post_lf["converged"]:
            continue

        restored_b, unrestored_b, restored_kw, unrestored_kw = _compute_load_split(post_lf)
        v_min = post_lf["summary"]["min_bus_voltage_pu"]
        v_max = post_lf["summary"]["max_bus_voltage_pu"]
        overloads = post_lf["summary"]["overloaded_branches_count"]
        losses_after = post_lf["summary"]["total_loss_kw"]

        # Emergency post-fault restoration voltage limit: >= 0.90 pu (or >= 0.88 if heavy) and <= 1.05 pu
        constraints_ok = (v_min >= 0.90) and (v_max <= 1.05) and (overloads == 0)

        # Rank: maximize restored load, prefer feasible constraints, minimize losses & tie count
        rank = (
            round(restored_kw, 1),
            1 if constraints_ok else 0,
            -losses_after - 5.0 * len(t_combo),
        )
        if best_rank is None or rank > best_rank:
            best_rank = rank
            best_candidate = {
                "tie_set": t_set,
                "post_lf": post_lf,
                "restored_b": restored_b,
                "downstream_restored": reconnected,
                "unrestored_b": unrestored_b,
                "restored_kw": restored_kw,
                "unrestored_kw": unrestored_kw,
                "losses_after": losses_after,
                "v_min": v_min,
                "constraints_ok": constraints_ok,
            }

    # No tie switch could reconnect isolated buses (e.g., fault on feeder head L1: 1->2)
    if best_candidate is None:
        post_lf = run_load_flow(
            network_id=network_id,
            load_multiplier=load_multiplier,
            open_branches=open_set,
            closed_ties=set(),
            save_csv=False,
        )
        restored_b, unrestored_b, restored_kw, unrestored_kw = _compute_load_split(post_lf)
        all_open = sorted(open_set | set(tie_ids))
        return {
            "network_id": meta["id"],
            "faulted_branch_id": faulted_branch_id,
            "restoration_supported": False,
            "radiality_preserved": True,
            "constraints_satisfied": post_lf["converged"],
            "switching_operations": [
                {
                    "action": "OPEN",
                    "branch_id": faulted_branch_id,
                    "from_bus": fault_br["from_bus"],
                    "to_bus": fault_br["to_bus"],
                }
            ],
            "open_branches": all_open,
            "closed_ties": [],
            "restored_buses": restored_b,
            "downstream_restored_buses": [],
            "unrestored_buses": unrestored_b,
            "restored_load_kw": restored_kw,
            "unrestored_load_kw": unrestored_kw,
            "losses_before_kw": round(losses_before, 3),
            "losses_after_kw": round(post_lf["summary"]["total_loss_kw"], 3),
            "min_voltage_after_pu": round(post_lf["summary"]["min_bus_voltage_pu"], 6),
            "pre_reconfig_loadflow": pre_lf,
            "post_reconfig_loadflow": post_lf,
            "engineering_explanation": (
                f"Isolating faulted feeder-head branch '{faulted_branch_id}' ({fault_br['from_bus']}→"
                f"{fault_br['to_bus']}) disconnects the sole substation source bus '{src_bus}' from "
                f"{len(unrestored_b)} downstream buses. None of the normally-open tie switches bridge back "
                "to an independent external substation source, so downstream backfeed restoration is not possible."
            ),
        }

    closed_ties_list = sorted(best_candidate["tie_set"])
    all_open = sorted(open_set | (set(tie_ids) - best_candidate["tie_set"]))
    ops = [
        {
            "action": "OPEN",
            "branch_id": faulted_branch_id,
            "from_bus": fault_br["from_bus"],
            "to_bus": fault_br["to_bus"],
        }
    ]
    for tid in closed_ties_list:
        tb = br_map[tid]
        ops.append(
            {
                "action": "CLOSE",
                "branch_id": tid,
                "from_bus": tb["from_bus"],
                "to_bus": tb["to_bus"],
            }
        )

    explanation = (
        f"Opened sectionalizing switches around '{faulted_branch_id}' and closed tie switch(es) "
        f"{', '.join(closed_ties_list)} to backfeed {len(best_candidate['downstream_restored'])} "
        f"isolated downstream buses while preserving strict radial topology. Total restored load: "
        f"{best_candidate['restored_kw']:.1f} kW; post-reconfiguration minimum voltage: "
        f"{best_candidate['v_min']:.4f} pu."
    )
    if not best_candidate["constraints_ok"]:
        explanation += (
            " Note: Post-restoration voltage falls slightly below the 0.90 pu emergency threshold "
            "or a branch approaches thermal limits under full load."
        )

    return {
        "network_id": meta["id"],
        "faulted_branch_id": faulted_branch_id,
        "restoration_supported": True,
        "radiality_preserved": True,
        "constraints_satisfied": bool(best_candidate["constraints_ok"]),
        "switching_operations": ops,
        "open_branches": all_open,
        "closed_ties": closed_ties_list,
        "restored_buses": best_candidate["restored_b"],
        "downstream_restored_buses": best_candidate["downstream_restored"],
        "unrestored_buses": best_candidate["unrestored_b"],
        "restored_load_kw": best_candidate["restored_kw"],
        "unrestored_load_kw": best_candidate["unrestored_kw"],
        "losses_before_kw": round(losses_before, 3),
        "losses_after_kw": round(best_candidate["losses_after"], 3),
        "min_voltage_after_pu": round(best_candidate["v_min"], 6),
        "pre_reconfig_loadflow": pre_lf,
        "post_reconfig_loadflow": best_candidate["post_lf"],
        "engineering_explanation": explanation,
    }
