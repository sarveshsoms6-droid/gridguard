import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, HeartPulse, Info } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';
import { gridApi } from '../services/api';

const CATEGORY_OPTIONS = ['Critical', 'High Priority', 'Normal'];

export function CriticalLoadsPage({
  topology,
  selectedNetworkId,
  activeSensors,
  faultResult,
  loadFlowResult,
  criticalLoadsResult,
  loading,
  onAnalyzeCriticalLoads,
}) {
  const faultableBranches = useMemo(
    () => (topology?.branches || []).filter((b) => !b.normally_open),
    [topology]
  );

  const defaultBranchId =
    faultResult?.fault_config?.branch_id ||
    faultableBranches[Math.min(5, Math.max(0, faultableBranches.length - 1))]?.branch_id ||
    '';

  const [branchIdInput, setBranchIdInput] = useState('');
  const branchId = faultableBranches.some((b) => b.branch_id === branchIdInput)
    ? branchIdInput
    : defaultBranchId;

  const [loadMultiplier, setLoadMultiplier] = useState(1.0);
  const [evaluateRestoration, setEvaluateRestoration] = useState(true);
  const [savingCategory, setSavingCategory] = useState(false);

  // Run initial critical load analysis when visiting tab if none present
  useEffect(() => {
    if (!criticalLoadsResult && branchId) {
      onAnalyzeCriticalLoads({
        faulted_branch_id: branchId,
        load_multiplier: 1.0,
        evaluate_restoration: true,
      });
    }
  }, [criticalLoadsResult, branchId, onAnalyzeCriticalLoads]);

  const handleAnalyze = (e) => {
    e.preventDefault();
    onAnalyzeCriticalLoads({
      faulted_branch_id: branchId || null,
      load_multiplier: loadMultiplier,
      evaluate_restoration: evaluateRestoration,
    });
  };

  const handleCategoryChange = async (loadId, newCategory) => {
    setSavingCategory(true);
    try {
      await gridApi.prioritizeCriticalLoads({
        network_id: selectedNetworkId,
        category_overrides: { [loadId]: newCategory },
      });
      await onAnalyzeCriticalLoads({
        faulted_branch_id: branchId || null,
        load_multiplier: loadMultiplier,
        evaluate_restoration: evaluateRestoration,
      });
    } finally {
      setSavingCategory(false);
    }
  };

  const { criticalCategories, affectedLoadBuses } = useMemo(() => {
    const cats = {};
    const aff = new Set();
    for (const l of criticalLoadsResult?.loads || []) {
      cats[l.bus_id] = l.category;
      if (l.is_affected) aff.add(l.bus_id);
    }
    return { criticalCategories: cats, affectedLoadBuses: aff };
  }, [criticalLoadsResult]);

  const s = criticalLoadsResult?.summary;
  const recSummary = criticalLoadsResult?.recovery_summary;

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Critical Load Prioritization"
        summary="Ranks hospitals and essential facilities first, then verifies whether backup switches can truly restore power."
        steps={[
          'Select a faulted branch and click Analyze Critical Load Impact to see which hospitals/plants lose power.',
          'Change any facility Category dropdown (Critical, High Priority, Normal) right inside the table to customize priorities.',
          'Remember: A hospital is only marked RESTORED if OpenDSS confirms a safe alternate backup path exists!',
        ]}
      />
      {/* Controls & Demo Labels Disclaimer */}
      <form onSubmit={handleAnalyze} className="scada-panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#192b45] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-md bg-rose-500/15 p-2 text-rose-400">
              <HeartPulse className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                Critical Load Impact &amp; Priority Restoration Analysis
              </h2>
              <p className="text-[11px] text-slate-400">
                Classifies facility importance, measures affected demand (kW), and validates restoration strictly against OpenDSS connectivity &amp; electrical limits.
              </p>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || savingCategory}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <HeartPulse className="h-4 w-4" />
            <span>{loading ? 'Analyzing...' : 'Analyze Critical Load Impact'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Faulted Branch to Isolate
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchIdInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-2 text-xs text-slate-100"
            >
              {faultableBranches.map((b) => (
                <option key={b.branch_id} value={b.branch_id}>
                  {b.branch_id}: {b.from_bus} → {b.to_bus}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Load Scaling ({Math.round(loadMultiplier * 100)}%)
            </label>
            <input
              type="range"
              min="0.5"
              max="1.5"
              step="0.05"
              value={loadMultiplier}
              onChange={(e) => setLoadMultiplier(parseFloat(e.target.value))}
              className="mt-3 w-full accent-rose-400"
            />
          </div>

          <div className="flex items-end pb-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={evaluateRestoration}
                onChange={(e) => setEvaluateRestoration(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
              <span>Evaluate OpenDSS Tie-Switch Restoration</span>
            </label>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-200">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span>
            <strong>Configurable Demonstration Labels:</strong>{' '}
            {criticalLoadsResult?.label_disclaimer ||
              'IEEE test feeders provide numeric bus loads without real customer metadata; editable facility labels are provided for prioritization demonstration. Restoration status requires real OpenDSS connectivity.'}
          </span>
        </div>
      </form>

      {criticalLoadsResult && s ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <MetricCard
              label="Total Affected Loads"
              value={s.total_affected_loads}
              unit={`/ ${s.total_loads}`}
              tone={s.total_affected_loads > 0 ? 'amber' : 'green'}
            />
            <MetricCard
              label="Critical Affected"
              value={s.critical_affected_loads}
              subtitle="Hospitals / Emergency"
              tone={s.critical_affected_loads > 0 ? 'red' : 'green'}
            />
            <MetricCard
              label="High-Priority Affected"
              value={s.high_priority_affected_loads}
              subtitle="Water / Industrial"
              tone={s.high_priority_affected_loads > 0 ? 'amber' : 'green'}
            />
            <MetricCard
              label="Normal Affected"
              value={s.normal_affected_loads}
              subtitle="Residential / Commercial"
              tone="blue"
            />
            <MetricCard
              label="Affected Demand"
              value={s.total_affected_demand_kw.toFixed(1)}
              unit="kW"
              subtitle={`Disconnected: ${(s.disconnected_demand_kw || 0).toFixed(1)} kW`}
              tone="amber"
            />
            <MetricCard
              label="Critical Demand"
              value={s.critical_affected_demand_kw.toFixed(1)}
              unit="kW"
              subtitle={`Restorable Critical: ${s.restorable_critical_pct.toFixed(1)}%`}
              tone={s.restorable_critical_pct < 100 ? 'red' : 'green'}
            />
          </div>

          {/* Restoration Recommendation Banner */}
          <div
            className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-xs ${
              recSummary?.restoration_supported
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            {recSummary?.restoration_supported ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            )}
            <div>
              <div className="font-semibold uppercase tracking-wider">
                Priority Restoration Assessment
              </div>
              <p className="mt-1 leading-relaxed">
                {criticalLoadsResult.restoration_recommendation}
              </p>
              {recSummary?.engineering_explanation && (
                <p className="mt-1 text-[11px] opacity-90">{recSummary.engineering_explanation}</p>
              )}
            </div>
          </div>

          {/* Visual Network Representation */}
          <div className="scada-panel p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
              Affected Loads &amp; Critical Infrastructure Network View
            </h3>
            {topology && (
              <NetworkDiagram
                topology={topology}
                loadFlowResult={loadFlowResult}
                faultedBranchId={criticalLoadsResult.faulted_branch_id}
                sensorBuses={activeSensors}
                criticalCategories={criticalCategories}
                affectedLoadBuses={affectedLoadBuses}
                heightClass="h-[380px]"
              />
            )}
          </div>

          {/* Editable Priority Load Impact Table */}
          <div className="scada-panel p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Priority-Based Load Impact &amp; Restoration Table
              </h3>
              <span className="text-[11px] text-slate-400">
                Edit any Category dropdown to reprioritize restoration ranking dynamically
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1d304e] text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Priority</th>
                    <th className="px-3 py-2">Load ID</th>
                    <th className="px-3 py-2">Facility Label (Demo)</th>
                    <th className="px-3 py-2">Category (Editable)</th>
                    <th className="px-3 py-2">Bus</th>
                    <th className="px-3 py-2">Demand (kW)</th>
                    <th className="px-3 py-2">Post-V (pu)</th>
                    <th className="px-3 py-2">Fault Status</th>
                    <th className="px-3 py-2">Restoration Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#15243b]">
                  {criticalLoadsResult.loads.map((row) => (
                    <tr key={row.load_id} className="hover:bg-[#122138]">
                      <td className="font-mono-num px-3 py-2 font-bold text-cyan-300">
                        #{row.restoration_priority}
                      </td>
                      <td className="font-mono-num px-3 py-2 font-semibold text-slate-100">
                        {row.load_id}
                      </td>
                      <td className="px-3 py-2 text-slate-300">{row.facility_label}</td>
                      <td className="px-3 py-2">
                        <select
                          value={row.category}
                          disabled={savingCategory}
                          onChange={(e) => handleCategoryChange(row.load_id, e.target.value)}
                          className={`rounded border px-2 py-1 text-[11px] font-semibold outline-none ${
                            row.category === 'Critical'
                              ? 'border-rose-500/40 bg-rose-950/50 text-rose-200'
                              : row.category === 'High Priority'
                              ? 'border-amber-500/40 bg-amber-950/40 text-amber-200'
                              : 'border-slate-700 bg-slate-900 text-slate-300'
                          }`}
                        >
                          {CATEGORY_OPTIONS.map((c) => (
                            <option key={c} value={c} className="bg-[#0a1322] text-slate-100">
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="font-mono-num px-3 py-2 text-slate-200">{row.bus_id}</td>
                      <td className="font-mono-num px-3 py-2 text-slate-200">
                        {row.demand_kw.toFixed(1)}
                      </td>
                      <td className="font-mono-num px-3 py-2 text-slate-300">
                        {row.voltage_pu.toFixed(4)}
                      </td>
                      <td className="font-mono-num px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            row.status === 'DISCONNECTED'
                              ? 'bg-red-500/15 text-red-300'
                              : row.status === 'UNDERVOLTAGE'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="font-mono-num px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            row.restoration_status === 'UNRESTORED'
                              ? 'bg-red-500/20 text-red-300'
                              : row.restoration_status === 'RESTORED_LOW_V' ||
                                row.restoration_status === 'SUPPLIED_LOW_V'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {row.restoration_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Critical Load Impact Not Evaluated"
          description="Select a faulted branch above and click ANALYZE CRITICAL LOAD IMPACT to inspect disconnected loads and OpenDSS-verified restoration priority."
        />
      )}
    </div>
  );
}
