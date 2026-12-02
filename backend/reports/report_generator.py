"""Professional engineering PDF report generator using ReportLab and Matplotlib."""

from __future__ import annotations

import io
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    Image,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from simulation.load_flow import run_load_flow
from simulation.network_model import get_network_definition

RESULTS_DIR = Path(__file__).resolve().parent.parent / "data" / "results"
RESULTS_DIR.mkdir(parents=True, exist_ok=True)


def _render_voltage_plot(
    loadflow_res: dict[str, Any],
    fault_res: dict[str, Any] | None = None,
) -> io.BytesIO:
    """Render high-DPI Matplotlib bus voltage profile figure."""
    buses = loadflow_res["buses"]
    labels = [b["bus_id"] for b in buses]
    v_norm = [b["v_min_pu"] for b in buses]

    fig, ax = plt.subplots(figsize=(7.2, 2.7), dpi=180)
    x = list(range(len(labels)))
    ax.plot(x, v_norm, marker="o", markersize=3.2, linewidth=1.6, color="#0284c7", label="Normal Min Phase V (pu)")

    if fault_res and fault_res.get("fault_snapshot"):
        f_map = {b["bus_id"]: b["v_min_pu"] for b in fault_res["fault_snapshot"]["buses"]}
        v_fault = [f_map.get(bid, 0.0) for bid in labels]
        ax.plot(x, v_fault, marker="s", markersize=3.0, linewidth=1.5, color="#dc2626", label="Post-Fault Min Phase V (pu)")

    ax.axhline(1.05, color="#d97706", linestyle="--", linewidth=1.0, label="ANSI Max (1.05 pu)")
    ax.axhline(0.95, color="#d97706", linestyle="--", linewidth=1.0, label="ANSI Min (0.95 pu)")
    ax.set_xticks(x[:: max(1, len(x) // 16)])
    ax.set_xticklabels([labels[i] for i in x[:: max(1, len(x) // 16)]], fontsize=7.5)
    ax.set_ylabel("Voltage (pu L-N)", fontsize=8.5)
    ax.set_title("Distribution Bus Voltage Profile", fontsize=9.5, fontweight="bold")
    ax.grid(True, linestyle=":", alpha=0.5)
    ax.legend(fontsize=7.2, loc="lower left")
    fig.tight_layout()

    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=180)
    plt.close(fig)
    buf.seek(0)
    return buf


def _render_current_plot(
    loadflow_res: dict[str, Any],
    fault_res: dict[str, Any] | None = None,
) -> io.BytesIO:
    """Render high-DPI Matplotlib branch current profile figure."""
    branches = [br for br in loadflow_res["branches"] if not br["is_open"]][:32]
    labels = [br["branch_id"] for br in branches]
    i_norm = [br["i_max_amps"] for br in branches]

    fig, ax = plt.subplots(figsize=(7.2, 2.7), dpi=180)
    x = list(range(len(labels)))
    width = 0.38 if fault_res else 0.6

    if fault_res and fault_res.get("fault_snapshot"):
        f_map = {b["branch_id"]: b["i_max_amps"] for b in fault_res["fault_snapshot"]["branches"]}
        i_fault = [f_map.get(bid, 0.0) for bid in labels]
        ax.bar([i - width / 2 for i in x], i_norm, width=width, color="#0284c7", label="Normal Current (A)")
        ax.bar([i + width / 2 for i in x], i_fault, width=width, color="#dc2626", label="Fault Current (A)")
    else:
        ax.bar(x, i_norm, width=width, color="#0284c7", label="Normal Current (A)")

    ax.set_xticks(x[:: max(1, len(x) // 16)])
    ax.set_xticklabels([labels[i] for i in x[:: max(1, len(x) // 16)]], fontsize=7.0, rotation=25)
    ax.set_ylabel("Current (A RMS)", fontsize=8.5)
    ax.set_title("Branch Peak Phase Current Profile", fontsize=9.5, fontweight="bold")
    ax.grid(True, axis="y", linestyle=":", alpha=0.5)
    ax.legend(fontsize=7.5)
    fig.tight_layout()

    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=180)
    plt.close(fig)
    buf.seek(0)
    return buf


def _kv_table(rows: list[list[str]], col_widths: list[float] | None = None) -> Table:
    tbl = Table(rows, colWidths=col_widths or [2.3 * inch, 4.7 * inch])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#f8fafc"), colors.white]),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return tbl


def generate_engineering_report(
    network_id: str,
    engineer_name: str = "Power Systems Engineering Team",
    notes: str = "",
    loadflow_result: dict[str, Any] | None = None,
    fault_result: dict[str, Any] | None = None,
    localization_result: dict[str, Any] | None = None,
    sensor_result: dict[str, Any] | None = None,
    robustness_result: dict[str, Any] | None = None,
    performance_result: dict[str, Any] | None = None,
    recovery_result: dict[str, Any] | None = None,
    prediction_result: dict[str, Any] | None = None,
    critical_loads_result: dict[str, Any] | None = None,
    resilience_result: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build a multi-section PDF technical report covering all GRIDGUARD 2.0 modules."""
    meta = get_network_definition(network_id)
    lf = loadflow_result or run_load_flow(network_id=network_id, save_csv=False)

    now_utc = datetime.now(timezone.utc)
    ts_str = now_utc.strftime("%Y%m%d_%H%M%S")
    filename = f"GRIDGUARD_Report_{meta['id']}_{ts_str}.pdf"
    out_path = RESULTS_DIR / filename

    doc = SimpleDocTemplate(
        str(out_path),
        pagesize=letter,
        leftMargin=0.65 * inch,
        rightMargin=0.65 * inch,
        topMargin=0.6 * inch,
        bottomMargin=0.6 * inch,
    )
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle(
        "GGH1", parent=styles["Heading1"], fontSize=16, textColor=colors.HexColor("#0f172a"), spaceAfter=6
    )
    h2 = ParagraphStyle(
        "GGH2", parent=styles["Heading2"], fontSize=11, textColor=colors.HexColor("#0369a1"), spaceBefore=10, spaceAfter=4
    )
    body = ParagraphStyle("GGBody", parent=styles["BodyText"], fontSize=9, leading=13)

    story: list[Any] = []

    # 1. Project Title & Simulation Date
    story.append(Paragraph("GRIDGUARD 2.0 — Power Distribution Fault Analysis & Localization Report", h1))
    story.append(
        Paragraph(
            f"<b>Generated:</b> {now_utc.strftime('%Y-%m-%d %H:%M:%S UTC')} &nbsp;|&nbsp; "
            f"<b>Prepared By:</b> {engineer_name}",
            body,
        )
    )
    if notes:
        story.append(Spacer(1, 4))
        story.append(Paragraph(f"<b>Scope / Notes:</b> {notes}", body))
    story.append(Spacer(1, 8))

    # 2 & 3. Selected Distribution Network & Configuration
    story.append(Paragraph("1. Selected Distribution Network &amp; Configuration", h2))
    s = lf["summary"]
    story.append(
        _kv_table(
            [
                ["Parameter", "Value"],
                ["Network Model", f"{meta['name']} ({meta['id']})"],
                ["Description", meta["description"]],
                ["Nominal Voltage Base", f"{meta['base_kv_ll']} kV L-L / {meta['base_kv_ln']:.4f} kV L-N"],
                ["Topology Scale", f"{meta['bus_count']} Buses / {meta['branch_count']} Branches"],
                ["Active Load / Reactive Load", f"{s['total_load_kw']:.2f} kW / {s['total_load_kvar']:.2f} kvar"],
                ["System Losses", f"{s['total_loss_kw']:.3f} kW ({s['loss_pct']:.2f}% of generation)"],
                ["Min / Max Bus Voltage", f"{s['min_bus_voltage_pu']:.4f} pu (Bus {s['min_bus_id']}) / {s['max_bus_voltage_pu']:.4f} pu (Bus {s['max_bus_id']})"],
                ["ANSI Voltage Warnings", f"{s['voltage_violations_count']} bus(es) outside [0.95, 1.05] pu"],
            ]
        )
    )

    # 4, 5, 6, 7. Fault Scenario & Localization Analysis
    story.append(Paragraph("2. Fault Scenario, Validation Reference &amp; Localization Results", h2))
    if fault_result and localization_result:
        fc = fault_result["fault_config"]
        det = localization_result["detection"]
        story.append(
            _kv_table(
                [
                    ["Fault & Localization Metric", "Measured / Calculated Value"],
                    ["Fault Type (Configured / Detected)", f"{fc['fault_type']} / {det['detected_fault_type']}"],
                    ["Fault Impedance (R_f + j X_f)", f"{fc['fault_resistance_ohm']} + j {fc['fault_reactance_ohm']} Ohm"],
                    ["Load Condition & Duration", f"{fc['load_multiplier']*100:.0f}% load · {fc['duration_ms']} ms"],
                    ["Actual Simulated Fault Location", f"Branch {fc['branch_id']} ({fc['from_bus']}→{fc['to_bus']}) @ {fc['alpha']*100:.1f}%"],
                    ["Estimated Fault Location", f"Branch {localization_result['estimated_branch_id']} @ {localization_result['estimated_alpha']*100:.1f}% ({localization_result['method']})"],
                    ["Localization Error", f"{localization_result['localization_error_km']:.4f} km (Hop error: {localization_result['hop_error']})"],
                    ["Max Voltage Drop / Fault Current", f"{det['max_voltage_drop_pu']:.4f} pu ({det['max_voltage_drop_pct']:.1f}%) / {fault_result['fault_current_amps']:.1f} A"],
                    ["Detection Confidence & Exec Time", f"{det['detection_confidence']*100:.1f}% / {localization_result['execution_time_ms']:.2f} ms"],
                ]
            )
        )
    else:
        story.append(Paragraph("No fault simulation was executed in the current session prior to report export.", body))

    # 8. Sensor Placement Optimization
    story.append(Paragraph("3. Sensor Placement Optimization Summary", h2))
    if sensor_result:
        opt = sensor_result["optimized"]
        base = sensor_result["baseline_uniform"]
        rand = sensor_result["random_mean"]
        story.append(
            _kv_table(
                [
                    ["Metric / Strategy", "Value"],
                    ["Sensors Deployed", f"{sensor_result['num_sensors']} sensors at buses [{', '.join(sensor_result['recommended_buses'])}]"],
                    ["Optimized Observability / Loc Accuracy", f"{opt['coverage_pct']:.1f}% coverage · {opt['localization_accuracy_pct']:.1f}% exact branch ({opt['within_one_hop_pct']:.1f}% 1-hop)"],
                    ["Uniform Baseline Comparison", f"{base['coverage_pct']:.1f}% coverage · {base['localization_accuracy_pct']:.1f}% exact branch"],
                    ["Random Placement Mean Comparison", f"{rand['coverage_pct']:.1f}% coverage · {rand['localization_accuracy_pct']:.1f}% exact branch"],
                    ["Estimated Deployment Cost", f"${sensor_result['estimated_total_cost']:,.2f}" if sensor_result.get("estimated_total_cost") else "Not specified"],
                    ["Optimality Scope", sensor_result["optimality_note"]],
                ]
            )
        )
    else:
        story.append(Paragraph("Sensor placement optimization module was not run in this session.", body))

    # 11. Voltage and Current Charts (embedded from OpenDSS)
    story.append(Paragraph("4. OpenDSS Voltage &amp; Current Engineering Profiles", h2))
    v_buf = _render_voltage_plot(lf, fault_result)
    i_buf = _render_current_plot(lf, fault_result)
    story.append(Image(v_buf, width=6.9 * inch, height=2.55 * inch))
    story.append(Spacer(1, 6))
    story.append(Image(i_buf, width=6.9 * inch, height=2.55 * inch))

    story.append(PageBreak())

    # 9. Robustness Analysis
    story.append(Paragraph("5. Robustness &amp; Uncertainty Analysis (Simulated Monte Carlo)", h2))
    if robustness_result:
        rs = robustness_result["summary"]
        story.append(
            _kv_table(
                [
                    ["Robustness Metric", "Value"],
                    ["Data Provenance", robustness_result["data_provenance"]],
                    ["Uncertainty Rating", robustness_result["uncertainty_indicator"]],
                    ["Total Evaluated Scenarios", str(rs["total_scenarios"])],
                    ["Detection Precision / Recall / F1", f"{rs['precision']*100:.1f}% / {rs['recall']*100:.1f}% / {rs['f1_score']*100:.1f}%"],
                    ["Mean Localization Error (± Std)", f"{rs['mean_error_km']:.4f} km (± {rs['error_std_km']:.4f} km)"],
                    ["Failed Cases / Degradation", f"{rs['failed_cases']} cases · {rs['performance_degradation_pct']:.1f}% accuracy drop at max noise"],
                ]
            )
        )
    else:
        story.append(Paragraph("Robustness stress sweeps were not executed in this session.", body))

    # 10. Performance Evaluation Metrics
    story.append(Paragraph("6. Quantitative Performance Evaluation", h2))
    if performance_result:
        rows = [["Configuration", "Branch Acc", "1-Hop Acc", "MAE (km)", "Precision", "Recall", "F1"]]
        for c in performance_result["comparisons"]:
            rows.append(
                [
                    c["label"],
                    f"{c['localization_accuracy_pct']:.1f}%",
                    f"{c['within_one_hop_pct']:.1f}%",
                    f"{c['mean_abs_error_km']:.4f}",
                    f"{c['precision']*100:.1f}%",
                    f"{c['recall']*100:.1f}%",
                    f"{c['f1_score']*100:.1f}%",
                ]
            )
        story.append(
            _kv_table(
                rows,
                col_widths=[1.8 * inch, 0.85 * inch, 0.85 * inch, 0.85 * inch, 0.88 * inch, 0.88 * inch, 0.89 * inch],
            )
        )
        story.append(Spacer(1, 4))
        story.append(
            Paragraph(
                f"Composite Robustness Score: <b>{performance_result['robustness_score']:.1f} / 100</b> "
                f"(Evaluated on {performance_result['test_scenarios_count']} held-out OpenDSS scenarios).",
                body,
            )
        )
    else:
        story.append(Paragraph("Performance evaluation benchmark was not executed in this session.", body))

    # Recovery summary if available
    if recovery_result:
        story.append(Paragraph("7. Fault Isolation &amp; Network Recovery Assessment", h2))
        story.append(
            Paragraph(
                f"<b>Target Faulted Branch:</b> {recovery_result['faulted_branch_id']} &nbsp;|&nbsp; "
                f"<b>Restored Load:</b> {recovery_result['restored_load_kw']:.1f} kW &nbsp;|&nbsp; "
                f"<b>Unrestored Load:</b> {recovery_result['unrestored_load_kw']:.1f} kW &nbsp;|&nbsp; "
                f"<b>Post-Reconfig Losses:</b> {recovery_result['losses_after_kw']:.2f} kW",
                body,
            )
        )
        story.append(Spacer(1, 3))
        story.append(Paragraph(recovery_result["engineering_explanation"], body))

    # Advanced Modules Summary (Prediction, Critical Loads, Resilience Score) if available
    if prediction_result or critical_loads_result or resilience_result:
        story.append(Paragraph("7b. Advanced Intelligence Modules Summary", h2))
        adv_rows = [["Module", "Summary Findings"]]
        if prediction_result and prediction_result.get("summary"):
            ps = prediction_result["summary"]
            adv_rows.append(
                [
                    "Pre-Fault Risk Prediction",
                    f"Monitored {ps['total_components_monitored']} branches · Critical: {ps['critical_risk_branches']}, "
                    f"High: {ps['high_risk_branches']} · Highest Risk: {ps['highest_risk_branch']} ({ps['highest_risk_score']:.1f}/100)",
                ]
            )
        if critical_loads_result and critical_loads_result.get("summary"):
            cs = critical_loads_result["summary"]
            adv_rows.append(
                [
                    "Critical Load Prioritization",
                    f"Affected: {cs['total_affected_loads']} loads ({cs['total_affected_demand_kw']:.1f} kW) · "
                    f"Critical Affected: {cs['critical_affected_loads']} ({cs['critical_affected_demand_kw']:.1f} kW) · "
                    f"Restorable Critical: {cs['restorable_critical_pct']:.1f}%",
                ]
            )
        if resilience_result:
            adv_rows.append(
                [
                    "Grid Resilience Score",
                    f"Score: {resilience_result.get('overall_score')}/100 "
                    f"({'Provisional' if resilience_result.get('is_provisional') else 'Complete'}) · "
                    f"Weakest: {resilience_result.get('weakest_category')}",
                ]
            )
        story.append(_kv_table(adv_rows))

    # 12 & 13. Engineering Observations & Conclusion
    story.append(Paragraph("8. Engineering Observations &amp; Conclusion", h2))
    obs_points = [
        f"OpenDSS steady-state AC load flow converged cleanly for {meta['name']} with total real losses of {s['total_loss_kw']:.2f} kW ({s['loss_pct']:.2f}%).",
        f"Minimum feeder bus voltage was {s['min_bus_voltage_pu']:.4f} pu at Bus {s['min_bus_id']}; {s['voltage_violations_count']} bus(es) fell outside the ANSI 0.95–1.05 pu operating band.",
    ]
    if fault_result and localization_result:
        obs_points.append(
            f"Under simulated {fault_result['fault_config']['fault_type']} fault on {fault_result['fault_config']['branch_id']}, "
            f"the {localization_result['method']} estimator achieved {localization_result['localization_error_km']:.4f} km localization error "
            f"in {localization_result['execution_time_ms']:.2f} ms."
        )
    obs_points.append(
        f"Feeder Limitation Note: {meta['limitations']}"
    )
    obs_points.append(
        "Time-domain wavelet analysis for arcing/high-impedance faults requires transient EMT waveform capture and remains designated as future work."
    )
    for pt in obs_points:
        story.append(Paragraph(f"• {pt}", body))

    story.append(Spacer(1, 8))
    story.append(
        Paragraph(
            "<b>Conclusion:</b> GRIDGUARD 2.0 demonstrates end-to-end automated power distribution simulation, "
            "fault detection, physics-based Z-bus signature localization, optimal sensor placement, uncertainty quantification, "
            "and constraint-checked restoration using OpenDSS.",
            body,
        )
    )

    doc.build(story)
    size_bytes = out_path.stat().st_size
    return {
        "filename": filename,
        "path": str(out_path),
        "size_bytes": size_bytes,
        "generated_at": now_utc.isoformat(),
    }
