import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Info, RefreshCw } from 'lucide-react';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { MetricCard } from '../components/MetricCard';
import { GenericComparisonBarChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';
import { gridApi } from '../services/api';

export function HeatmapPage({
  topology,
  selectedNetworkId,
  activeSensors,
  faultResult,
  loadFlowResult,
  simulationHistory = [],
  onNavigateFaults,
}) {
  const [mode, setMode] = useState(faultResult ? 'fault' : 'normal');
  const [selectedScenarioId, setSelectedScenarioId] = useState(faultResult?.scenario_id || '');
  const [compareScenarioId, setCompareScenarioId] = useState('');
  const [heatmapResult, setHeatmapResult] = useState(null);
  const [compareHeatmap, setCompareHeatmap] = useState(null);
  const [selectedBranchId, setSelectedBranchId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const faultScenarios = useMemo(
    () =>
      simulationHistory.filter(
        (h) => h.network_id === selectedNetworkId && h.run_kind === 'fault'
      ),
    [simulationHistory, selectedNetworkId]
  );

  const effectiveScenarioId = useMemo(() => {
    if (mode === 'normal') return '';
    if (selectedScenarioId && faultScenarios.some((s) => s.simulation_id === selectedScenarioId)) {
      return selectedScenarioId;
    }
    return faultResult?.scenario_id || faultScenarios[0]?.simulation_id || '';
  }, [mode, selectedScenarioId, faultScenarios, faultResult]);

  useEffect(() => {
    let active = true;
    async function compute() {
      setLoading(true);
      try {
        const res = await gridApi.computeProbabilityHeatmap({
          network_id: selectedNetworkId,
          mode,
          scenario_id: mode === 'fault' && effectiveScenarioId ? effectiveScenarioId : null,
          sensor_buses: activeSensors,
        });
        if (!active) return;
        setHeatmapResult(res);
        setError(null);
        if (res.top_suspected_branches?.length > 0) {
          setSelectedBranchId((prev) => prev || res.top_suspected_branches[0].branch_id);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    compute();
    return () => {
      active = false;
    };
  }, [selectedNetworkId, mode, effectiveScenarioId, activeSensors, faultResult, loadFlowResult]);

  useEffect(() => {
    let active = true;
    async function loadCompare() {
      if (!compareScenarioId) {
        setCompareHeatmap(null);
        return;
      }
      try {
        const res = await gridApi.computeProbabilityHeatmap({
          network_id: selectedNetworkId,
          mode: 'fault',
          scenario_id: compareScenarioId,
          sensor_buses: activeSensors,
        });
        if (active) setCompareHeatmap(res);
      } catch {
        if (active) setCompareHeatmap(null);
      }
    }
    loadCompare();
    return () => {
      active = false;
    };
  }, [compareScenarioId, selectedNetworkId, activeSensors]);

  const branchHeatmapMap = useMemo(() => {
    if (!heatmapResult?.branches) return null;
    const map = {};
    for (const br of heatmapResult.branches) {
      map[br.branch_id] = {
        suspicion_score: br.suspicion_score,
        stroke: br.color,
        rank: br.rank,
      };
    }
    return map;
  }, [heatmapResult]);

  const selectedBranchDetail = useMemo(() => {
    if (!selectedBranchId || !heatmapResult?.branches) return null;
    return heatmapResult.branches.find((b) => b.branch_id === selectedBranchId) || null;
  }, [selectedBranchId, heatmapResult]);

  const topFive = useMemo(
    () => heatmapResult?.top_suspected_branches || [],
    [heatmapResult]
  );

  const comparisonChartData = useMemo(() => {
    if (!topFive.length) return [];
    const cmpMap = {};
    for (const br of compareHeatmap?.branches || []) {
      cmpMap[br.branch_id] = br.suspicion_pct;
    }
    return topFive.map((br) => ({
      branch: `${br.branch_id} (#${br.rank})`,
      primary_pct: br.suspicion_pct,
      compare_pct: compareHeatmap ? cmpMap[br.branch_id] || 0 : undefined,
    }));
  }, [topFive, compareHeatmap]);

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Fault Probability Heatmap"
        summary="Highlights which power lines are most likely faulted (Green = safe/low suspicion, Red = highest suspicion) based on sensor clues."
        steps={[
          'First run a fault in Fault Analysis (or click Run New Fault), then switch between Normal Baseline and Fault Simulation.',
          'Click any branch or item in the Top 5 Suspected Branches list to inspect its residual score and supporting sensors.',
          'Use the second dropdown to compare suspicion distributions across two different fault scenarios.',
        ]}
      />
      {/* Controls & Calibration Disclaimer */}
      <div className="scada-panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#192b45] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-md bg-orange-500/15 p-2 text-orange-400">
              <Flame className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                Fault Probability Heatmap — Normalized Suspicion Distribution
              </h2>
              <p className="text-[11px] text-slate-400">
                Evaluates all candidate branches solely from monitored sensor residuals using Z-bus localization physics.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-md border border-[#24395a] bg-[#0a1322] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('normal')}
                className={`rounded px-3 py-1 font-medium ${
                  mode === 'normal'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Normal Baseline
              </button>
              <button
                type="button"
                onClick={() => setMode('fault')}
                className={`rounded px-3 py-1 font-medium ${
                  mode === 'fault' ? 'bg-red-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Fault Simulation
              </button>
            </div>

            {mode === 'fault' && faultScenarios.length > 0 && (
              <select
                value={effectiveScenarioId}
                onChange={(e) => setSelectedScenarioId(e.target.value)}
                className="rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-xs text-slate-100"
              >
                {faultScenarios.map((s) => (
                  <option key={s.simulation_id} value={s.simulation_id}>
                    {s.fault_type} on {s.fault_branch_id} ({s.simulation_id})
                  </option>
                ))}
              </select>
            )}

            {faultScenarios.length >= 2 && (
              <select
                value={compareScenarioId}
                onChange={(e) => setCompareScenarioId(e.target.value)}
                className="rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-xs text-cyan-200"
              >
                <option value="">Compare against Scenario...</option>
                {faultScenarios.map((s) => (
                  <option key={s.simulation_id} value={s.simulation_id}>
                    vs {s.fault_type} on {s.fault_branch_id} ({s.simulation_id})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={onNavigateFaults}
              className="inline-flex items-center gap-1 rounded-md border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-500/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Run New Fault</span>
            </button>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            <strong>Score Interpretation:</strong>{' '}
            {heatmapResult?.calibration_note ||
              'Normalized Boltzmann suspicion weights computed independently from sensor observations (not statistically calibrated probabilities and never set to 100% from known ground truth).'}
          </span>
        </div>

        {/* Heatmap Color Legend */}
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded bg-emerald-500" /> Green: Low Suspicion
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded bg-yellow-400" /> Yellow: Moderate Suspicion
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded bg-orange-500" /> Orange: High Suspicion
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded bg-red-500" /> Red: Highest Suspicion
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {heatmapResult ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Heatmap State"
              value={heatmapResult.fault_detected ? 'FAULT ACTIVE' : 'NORMAL'}
              subtitle={`Detected Type: ${heatmapResult.detected_fault_type}`}
              tone={heatmapResult.fault_detected ? 'red' : 'green'}
            />
            <MetricCard
              label="Top Suspected Branch"
              value={heatmapResult.estimated_branch_id || 'None'}
              unit={
                heatmapResult.estimated_alpha !== null &&
                heatmapResult.estimated_alpha !== undefined
                  ? `@ ${Math.round(heatmapResult.estimated_alpha * 100)}%`
                  : ''
              }
              subtitle={
                topFive[0]
                  ? `Suspicion Score: ${topFive[0].suspicion_pct.toFixed(1)}% (Rank #1)`
                  : 'Baseline uniform'
              }
              tone={heatmapResult.fault_detected ? 'red' : 'green'}
            />
            <MetricCard
              label="Score Type"
              value="SUSPICION"
              subtitle="Normalized residual weights (sum 100%)"
              tone="amber"
            />
            <MetricCard
              label="Monitored Sensors"
              value={activeSensors.length}
              subtitle={`Compute time: ${heatmapResult.execution_time_ms.toFixed(2)} ms`}
              tone="cyan"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="scada-panel p-4 lg:col-span-2">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Network Suspicion Heatmap (Click Any Branch to Inspect Deviations)
              </h3>
              {topology && (
                <NetworkDiagram
                  topology={topology}
                  loadFlowResult={heatmapResult.snapshot}
                  estimatedBranchId={heatmapResult.estimated_branch_id}
                  estimatedAlpha={heatmapResult.estimated_alpha}
                  sensorBuses={activeSensors}
                  selectedBranchId={selectedBranchId}
                  onSelectBranch={(id) => setSelectedBranchId(id)}
                  branchHeatmap={branchHeatmapMap}
                  heightClass="h-[440px]"
                />
              )}
            </div>

            {/* Branch Suspicion Inspector & Top 5 */}
            <div className="scada-panel flex flex-col justify-between p-4 text-xs">
              <div>
                <h3 className="mb-2.5 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  Selected Branch Suspicion Detail
                </h3>
                {selectedBranchDetail ? (
                  <div className="space-y-2 font-mono-num">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Branch / Rank</span>
                      <span className="font-bold text-slate-100">
                        {selectedBranchDetail.branch_id} (Rank #{selectedBranchDetail.rank})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Connected Buses</span>
                      <span>
                        {selectedBranchDetail.from_bus} ↔ {selectedBranchDetail.to_bus}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Normalized Suspicion</span>
                      <span
                        className="font-bold"
                        style={{ color: selectedBranchDetail.color }}
                      >
                        {selectedBranchDetail.suspicion_pct.toFixed(2)}% ({selectedBranchDetail.suspicion_tier})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Z-Bus Voltage Residual</span>
                      <span>
                        {selectedBranchDetail.voltage_residual !== null
                          ? selectedBranchDetail.voltage_residual.toFixed(5)
                          : 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Current Path Penalty</span>
                      <span>
                        {selectedBranchDetail.current_path_penalty !== null
                          ? selectedBranchDetail.current_path_penalty.toFixed(4)
                          : 'N/A'}
                      </span>
                    </div>
                    {selectedBranchDetail.branch_current_delta_amps !== null && (
                      <div className="flex justify-between">
                        <span className="text-slate-400">Measured ΔI</span>
                        <span className="text-amber-300">
                          {selectedBranchDetail.branch_current_delta_amps.toFixed(2)} A
                        </span>
                      </div>
                    )}

                    <div className="mt-2 rounded border border-[#1a2c48] bg-[#0a1322] p-2.5">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Supporting Sensor Observations
                      </div>
                      {(selectedBranchDetail.supporting_sensors || []).length > 0 ? (
                        selectedBranchDetail.supporting_sensors.map((ss) => (
                          <div key={ss.bus_id} className="flex justify-between py-0.5 text-[11px]">
                            <span className="text-cyan-300">
                              Bus {ss.bus_id} ({ss.relation})
                            </span>
                            <span>ΔV {ss.voltage_deviation_pu.toFixed(4)} pu</span>
                          </div>
                        ))
                      ) : (
                        <div className="text-[11px] text-slate-500">
                          No significant sensor deviations recorded.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="py-4 text-center text-slate-500">
                    Click a branch on the diagram or Top 5 list below.
                  </div>
                )}

                <h4 className="mt-4 mb-2 border-b border-[#192b45] pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Top 5 Suspected Branches
                </h4>
                <div className="space-y-1.5">
                  {topFive.map((br) => (
                    <button
                      key={br.branch_id}
                      type="button"
                      onClick={() => setSelectedBranchId(br.branch_id)}
                      className={`scada-subpanel flex w-full items-center justify-between px-2.5 py-2 text-left font-mono-num text-[11px] transition ${
                        selectedBranchId === br.branch_id
                          ? 'border-cyan-400'
                          : 'hover:border-slate-600'
                      }`}
                    >
                      <span>
                        #{br.rank} {br.branch_id} ({br.from_bus}→{br.to_bus})
                      </span>
                      <span style={{ color: br.color }} className="font-bold">
                        {br.suspicion_pct.toFixed(1)}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Top 5 Distribution & Scenario Comparison Bar Chart */}
          <div className="scada-panel p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
              Top 5 Suspicion Distribution (%) {compareHeatmap ? '— Scenario Comparison' : ''}
            </h3>
            <GenericComparisonBarChart
              data={comparisonChartData}
              xKey="branch"
              bars={[
                { key: 'primary_pct', name: 'Active Scenario Suspicion (%)', color: '#ef4444' },
                ...(compareHeatmap
                  ? [{ key: 'compare_pct', name: 'Comparison Scenario (%)', color: '#22d3ee' }]
                  : []),
              ]}
              yUnit="%"
              height={240}
            />
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Computing Heatmap"
          description="Evaluating sensor residuals across network branches..."
        />
      )}
    </div>
  );
}
