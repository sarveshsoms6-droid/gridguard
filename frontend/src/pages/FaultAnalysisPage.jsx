import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Crosshair, Zap } from 'lucide-react';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { MetricCard } from '../components/MetricCard';
import { VoltageProfileChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function FaultAnalysisPage({
  topology,
  activeSensors,
  faultResult,
  localizationResult,
  loading,
  onRunFaultAndLocalize,
  viewMode = 'localization',
  voltageDropThresholdPu = 0.03,
  onNavigate,
}) {
  const faultableBranches = useMemo(() => {
    return (topology?.branches || []).filter((b) => !b.normally_open);
  }, [topology]);

  const defaultBranchId = useMemo(() => {
    const preferred =
      faultableBranches.find((b) => (b.phases || []).length === 3) || faultableBranches[0];
    return preferred?.branch_id || '';
  }, [faultableBranches]);

  const [branchIdInput, setBranchIdInput] = useState('');
  const [faultTypeInput, setFaultTypeInput] = useState('LG');
  const [alpha, setAlpha] = useState(0.4);
  const [resistanceOhm, setResistanceOhm] = useState(1.5);
  const [reactanceOhm, setReactanceOhm] = useState(0.2);
  const [durationMs, setDurationMs] = useState(120);
  const [loadMultiplier, setLoadMultiplier] = useState(1.0);
  const [method, setMethod] = useState('proposed_impedance_residual');

  const branchId = faultableBranches.some((b) => b.branch_id === branchIdInput)
    ? branchIdInput
    : defaultBranchId;

  const selectedBranchObj = faultableBranches.find((b) => b.branch_id === branchId);
  const phaseCount = selectedBranchObj?.phases?.length || 3;

  const allowedFaultTypes = useMemo(() => {
    const types = [{ id: 'LG', label: 'Single Line-to-Ground (LG)' }];
    if (phaseCount >= 2) {
      types.push({ id: 'LL', label: 'Line-to-Line (LL)' });
      types.push({ id: 'LLG', label: 'Double Line-to-Ground (LLG)' });
    }
    if (phaseCount >= 3) {
      types.push({ id: 'LLL', label: 'Three-Phase (LLL)' });
    }
    return types;
  }, [phaseCount]);

  const faultType = allowedFaultTypes.some((t) => t.id === faultTypeInput)
    ? faultTypeInput
    : 'LG';

  const handleExecute = (e) => {
    e.preventDefault();
    onRunFaultAndLocalize({
      branch_id: branchId,
      fault_type: faultType,
      alpha,
      fault_resistance_ohm: resistanceOhm,
      fault_reactance_ohm: reactanceOhm,
      duration_ms: durationMs,
      load_multiplier: loadMultiplier,
      method,
    });
  };

  const preFaultBuses = faultResult?.normal_snapshot?.buses || [];
  const postFaultBuses = faultResult?.fault_snapshot?.buses || [];

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Fault Lab & Blind Localization"
        summary="Simulates a short-circuit on a chosen branch, then asks the algorithm to find it using only sparse sensor readings."
        steps={[
          'Choose a Faulted Branch (e.g. L6), a Fault Type (LG = 1 wire to ground, LLL = 3-phase short), and distance along the wire.',
          'Click Inject & Localize Fault. The localization algorithm never sees your chosen branch—it estimates it purely from voltage drops & currents.',
          'Compare Estimated Fault Location vs Actual Simulated Fault and check the RED faulted line on the diagram.',
        ]}
      />
      {/* Fault Configuration Form */}
      <form onSubmit={handleExecute} className="scada-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#192b45] pb-2.5">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Fault Scenario Configuration &amp; Blind Localization Pipeline
            </h2>
            <p className="text-[11px] text-slate-400">
              1) OpenDSS solves pre-fault &amp; post-fault steady state → 2) Detector analyzes sensor residuals → 3) Localization algorithm estimates fault branch &amp; distance without seeing ground truth.
            </p>
          </div>
          <span className="font-mono-num rounded border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-300">
            Using {activeSensors.length} Sensor Buses
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Faulted Branch (Ground Truth)
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchIdInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            >
              {faultableBranches.map((b) => (
                <option key={b.branch_id} value={b.branch_id}>
                  {b.branch_id}: {b.from_bus} → {b.to_bus} ({(b.phases || []).join('')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Fault Type
            </label>
            <select
              value={faultType}
              onChange={(e) => setFaultTypeInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            >
              {allowedFaultTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Position Along Branch ({Math.round(alpha * 100)}%)
            </label>
            <input
              type="range"
              min="0.05"
              max="0.95"
              step="0.05"
              value={alpha}
              onChange={(e) => setAlpha(parseFloat(e.target.value))}
              className="mt-2.5 w-full accent-red-500"
            />
            <div className="flex justify-between font-mono-num text-[10px] text-slate-500">
              <span>5% ({selectedBranchObj?.from_bus})</span>
              <span>95% ({selectedBranchObj?.to_bus})</span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Localization Algorithm
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            >
              <option value="proposed_impedance_residual">
                Proposed: Z-Bus Signature + Current Residual
              </option>
              <option value="baseline_voltage_sag">
                Baseline: Max Voltage-Drop Ranking
              </option>
              <option value="ml_hybrid">
                ML Hybrid: RandomForest + Z-Bus Physics
              </option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Fault Resistance R_f (Ω)
            </label>
            <input
              type="number"
              min="0.001"
              max="200"
              step="any"
              value={resistanceOhm}
              onChange={(e) => setResistanceOhm(parseFloat(e.target.value) || 0.01)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Fault Reactance X_f (Ω)
            </label>
            <input
              type="number"
              min="0"
              max="100"
              step="any"
              value={reactanceOhm}
              onChange={(e) => setReactanceOhm(parseFloat(e.target.value) || 0)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Load Condition ({Math.round(loadMultiplier * 100)}%) &amp; Duration (ms)
            </label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0.5"
                max="1.5"
                step="any"
                value={loadMultiplier}
                onChange={(e) => setLoadMultiplier(parseFloat(e.target.value) || 1.0)}
                className="font-mono-num w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
                title="Load multiplier (0.5 to 1.5)"
              />
              <input
                type="number"
                min="10"
                max="5000"
                step="10"
                value={durationMs}
                onChange={(e) => setDurationMs(parseInt(e.target.value, 10) || 100)}
                className="font-mono-num w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
                title="Simulated fault clearing duration (ms)"
              />
            </div>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={loading || !branchId}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white shadow transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Zap className="h-4 w-4" />
              <span>{loading ? 'Simulating...' : 'Inject & Localize Fault'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Localization & Detection Results */}
      {faultResult && localizationResult ? (
        viewMode === 'detection' ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Detection Status"
                value={localizationResult.detection.fault_detected ? 'FAULT DETECTED' : 'NORMAL'}
                subtitle={`Confidence: ${(localizationResult.detection.detection_confidence * 100).toFixed(1)}%`}
                icon={localizationResult.detection.fault_detected ? AlertCircle : CheckCircle2}
                tone={localizationResult.detection.fault_detected ? 'red' : 'green'}
              />
              <MetricCard
                label="Classified Fault Type"
                value={localizationResult.detection.detected_fault_type}
                subtitle={`SNR Z-score: ${(localizationResult.detection.snr_z_score || 0).toFixed(2)} · Threshold ${voltageDropThresholdPu} pu`}
                icon={Zap}
                tone={localizationResult.detection.fault_detected ? 'amber' : 'cyan'}
              />
              <MetricCard
                label="Peak Voltage Drop"
                value={localizationResult.detection.max_voltage_drop_pu.toFixed(4)}
                unit="pu"
                subtitle={`${localizationResult.detection.max_voltage_drop_pct.toFixed(1)}% sag across ${localizationResult.detection.affected_buses.length} triggered sensor(s)`}
                tone="red"
              />
              <MetricCard
                label="Peak Current Surge"
                value={localizationResult.detection.max_current_change_amps.toFixed(1)}
                unit="A"
                subtitle={`Ratio: ${(localizationResult.detection.max_current_ratio || 1).toFixed(2)}× pre-fault · Substation ${faultResult.fault_current_amps.toFixed(1)} A`}
                tone="cyan"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="scada-panel p-4 lg:col-span-2">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    Sensor Disturbance Matrix (Pre-Fault vs Fault ΔV)
                  </h3>
                  {onNavigate && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('fault_localization')}
                        className="rounded-md border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-[11px] font-semibold text-blue-300 hover:bg-blue-500/20"
                      >
                        Open Fault Localization →
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('fault_heatmap')}
                        className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                      >
                        View Probability Heatmap →
                      </button>
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#1d304e] text-[11px] uppercase text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Sensor Bus</th>
                        <th className="px-3 py-2">Max Phase ΔV (pu)</th>
                        <th className="px-3 py-2">Sag (% Nominal)</th>
                        <th className="px-3 py-2">Threshold Trigger</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#15243b] font-mono-num">
                      {Object.entries(localizationResult.detection.bus_voltage_drops_pu || {})
                        .sort(([, a], [, b]) => b - a)
                        .map(([busId, dropPu]) => {
                          const triggered = dropPu >= voltageDropThresholdPu;
                          return (
                            <tr key={busId} className="hover:bg-[#122138]">
                              <td className="px-3 py-2 font-semibold text-cyan-300">
                                Bus {busId}
                              </td>
                              <td className="px-3 py-2 text-slate-100">
                                {Number(dropPu).toFixed(4)} pu
                              </td>
                              <td className="px-3 py-2 text-slate-300">
                                {(Number(dropPu) * 100).toFixed(2)}%
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                    triggered
                                      ? 'bg-red-500/15 text-red-300'
                                      : 'bg-emerald-500/15 text-emerald-300'
                                  }`}
                                >
                                  {triggered ? 'ABNORMAL' : 'WITHIN BAND'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="scada-panel flex flex-col justify-between p-4 text-xs">
                <div>
                  <h3 className="mb-3 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Detection Summary
                  </h3>
                  <div className="space-y-2 font-mono-num text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Scenario ID</span>
                      <span className="text-slate-200">{faultResult.scenario_id}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Configured Type</span>
                      <span className="text-slate-200">{faultResult.fault_config.fault_type}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Detected Type</span>
                      <span className="font-semibold text-red-300">
                        {localizationResult.detection.detected_fault_type}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Triggered Sensors</span>
                      <span className="text-cyan-300">
                        {localizationResult.detection.affected_buses.length} / {activeSensors.length}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Fault Duration</span>
                      <span className="text-slate-200">{faultResult.fault_config.duration_ms} ms</span>
                    </div>
                  </div>
                </div>
                <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
                  Detection operates exclusively on normal vs. post-fault sensor voltage sags, phase sequence residuals, and branch current ratios without knowing the fault location.
                </p>
              </div>
            </div>

            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Normal vs Fault Voltage Profile Comparison (pu L-N)
              </h3>
              <VoltageProfileChart
                buses={preFaultBuses}
                comparisonBuses={postFaultBuses}
                height={250}
              />
            </div>
          </>
        ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Estimated Fault Location"
              value={localizationResult.estimated_branch_id}
              unit={`@ ${Math.round(localizationResult.estimated_alpha * 100)}%`}
              subtitle={`Method: ${localizationResult.method}`}
              icon={Crosshair}
              tone={localizationResult.exact_branch_match ? 'green' : 'amber'}
            />
            <MetricCard
              label="Actual Simulated Fault"
              value={localizationResult.actual_branch_id}
              unit={`@ ${Math.round(localizationResult.actual_alpha * 100)}%`}
              subtitle={`Fault Type: ${faultResult.fault_config.fault_type} (Z=${resistanceOhm}+j${reactanceOhm} Ω)`}
              icon={AlertCircle}
              tone="red"
            />
            <MetricCard
              label="Localization Error"
              value={localizationResult.localization_error_km.toFixed(4)}
              unit="km"
              subtitle={`Hop Error: ${localizationResult.hop_error} · Branch Match: ${
                localizationResult.exact_branch_match ? 'EXACT' : 'OFFSET'
              }`}
              icon={CheckCircle2}
              tone={localizationResult.localization_error_km < 0.25 ? 'green' : 'amber'}
            />
            <MetricCard
              label="Detection & Confidence"
              value={`${(localizationResult.detection.detection_confidence * 100).toFixed(1)}%`}
              subtitle={`Max ΔV: ${localizationResult.detection.max_voltage_drop_pu.toFixed(4)} pu · Max ΔI: ${localizationResult.detection.max_current_change_amps.toFixed(1)} A`}
              tone="cyan"
              tooltip="Calibrated from signal-to-noise ratio of sensor voltage sag and branch current surge residuals."
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="scada-panel p-4 lg:col-span-2">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Fault Localization Map (Red = Actual Faulted Branch)
                </h3>
                <span className="font-mono-num text-[11px] text-slate-400">
                  Exec time: {localizationResult.execution_time_ms.toFixed(2)} ms
                </span>
              </div>
              <NetworkDiagram
                topology={topology}
                loadFlowResult={faultResult.fault_snapshot}
                faultedBranchId={faultResult.fault_config.branch_id}
                faultAlpha={faultResult.fault_config.alpha}
                estimatedBranchId={localizationResult.estimated_branch_id}
                estimatedAlpha={localizationResult.estimated_alpha}
                sensorBuses={activeSensors}
                heightClass="h-[420px]"
              />
            </div>

            {/* Candidate Ranking & Measurements Summary */}
            <div className="scada-panel flex flex-col justify-between p-4 text-xs">
              <div>
                <h3 className="mb-3 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  Top Candidate Fault Branches
                </h3>
                <div className="space-y-2">
                  {(localizationResult.top_candidates || []).map((cand, idx) => (
                    <div
                      key={cand.branch_id}
                      className={`scada-subpanel flex items-center justify-between p-2.5 ${
                        idx === 0 ? 'border-cyan-500/40' : ''
                      }`}
                    >
                      <div>
                        <div className="font-mono-num font-semibold text-slate-100">
                          #{idx + 1} Branch {cand.branch_id} ({cand.from_bus}→{cand.to_bus})
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-400">
                          Est. pos: {Math.round(cand.estimated_alpha * 100)}%
                        </div>
                      </div>
                      <div className="text-right font-mono-num">
                        <div className="text-cyan-300">Score {cand.score.toFixed(4)}</div>
                        {cand.branch_id === localizationResult.actual_branch_id && (
                          <span className="text-[10px] font-semibold text-red-400">ACTUAL</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 rounded border border-[#1a2c48] bg-[#091220] p-3">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                    Electrical Fault Signature
                  </div>
                  <div className="space-y-1.5 font-mono-num text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Detected Type</span>
                      <span className="text-red-300 font-semibold">
                        {localizationResult.detection.detected_fault_type}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Fault Current (Substation ΔI)</span>
                      <span className="text-amber-300">
                        {faultResult.fault_current_amps.toFixed(1)} A
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Max Voltage Drop</span>
                      <span className="text-red-300">
                        {localizationResult.detection.max_voltage_drop_pu.toFixed(4)} pu (
                        {(localizationResult.detection.max_voltage_drop_pct).toFixed(1)}%)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Fault Duration (Configured)</span>
                      <span className="text-slate-200">{faultResult.fault_config.duration_ms} ms</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 text-[11px] text-slate-400">
                Note: The localization module only receives pre/post-fault sensor measurements at buses [{activeSensors.join(', ')}] and network impedance parameters.
              </div>
            </div>
          </div>

          <div className="scada-panel p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
              Normal vs Fault Voltage Profile Comparison (pu L-N)
            </h3>
            <VoltageProfileChart
              buses={preFaultBuses}
              comparisonBuses={postFaultBuses}
              height={250}
            />
          </div>
        </>
        )
      ) : (
        <EmptyEngineState
          title="No Fault Simulation Executed"
          description="Select a target branch, fault type (LG, LL, LLG, LLL), and impedance above, then click INJECT & LOCALIZE FAULT to run OpenDSS fault analysis."
        />
      )}
    </div>
  );
}
