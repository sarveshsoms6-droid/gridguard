import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, GitFork, Info } from 'lucide-react';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { MetricCard } from '../components/MetricCard';
import { VoltageProfileChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function RecoveryPage({
  topology,
  recoveryResult,
  activeSensors,
  loading,
  onRunReconfigure,
}) {
  const sectionalizableBranches = useMemo(
    () => (topology?.branches || []).filter((b) => !b.normally_open),
    [topology]
  );

  const defaultBranchId =
    sectionalizableBranches[Math.min(4, Math.max(0, sectionalizableBranches.length - 1))]
      ?.branch_id || '';

  const [faultBranchInput, setFaultBranchInput] = useState('');
  const faultBranchId = sectionalizableBranches.some((b) => b.branch_id === faultBranchInput)
    ? faultBranchInput
    : defaultBranchId;

  const handleEvaluate = (e) => {
    e.preventDefault();
    onRunReconfigure({ faulted_branch_id: faultBranchId });
  };

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Network Recovery & Reconfiguration"
        summary="Tests isolating a faulted branch and closing backup tie switches to restore electricity safely."
        steps={[
          'Select any faulted line (e.g. L6 in IEEE 33-Bus) and click Evaluate Recovery.',
          'Check the Switching Sequence (OPEN faulted line, CLOSE backup tie) and compare Voltage Before vs After.',
          'Try switching to IEEE 13-Bus in the sidebar—since it has no backup ties, the system honestly reports why downstream power cannot be backfed.',
        ]}
      />
      <form
        onSubmit={handleEvaluate}
        className="scada-panel flex flex-wrap items-end justify-between gap-4 p-4"
      >
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Fault Isolation &amp; Service Restoration (FLISR)
          </h2>
          <p className="text-[11px] text-slate-400">
            Isolates the selected faulted section, checks radial spanning-tree connectivity, evaluates tie-switch paths, and verifies OpenDSS voltage &amp; thermal constraints.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Faulted Branch to Isolate
            </label>
            <select
              value={faultBranchId}
              onChange={(e) => setFaultBranchInput(e.target.value)}
              className="mt-1 rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100"
            >
              {sectionalizableBranches.map((b) => (
                <option key={b.branch_id} value={b.branch_id}>
                  {b.branch_id}: {b.from_bus} → {b.to_bus}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={loading || !faultBranchId}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <GitFork className="h-4 w-4" />
            <span>{loading ? 'Evaluating Paths...' : 'Evaluate Recovery'}</span>
          </button>
        </div>
      </form>

      {recoveryResult ? (
        <>
          {/* Topological Explanation Banner */}
          <div
            className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-xs ${
              recoveryResult.restoration_supported
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            {recoveryResult.restoration_supported ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            )}
            <div>
              <div className="font-semibold uppercase tracking-wider">
                {recoveryResult.restoration_supported
                  ? 'Alternative Supply Path Verified via Tie Switch Reconfiguration'
                  : 'Alternative Restoration Limited / Unsupported'}
              </div>
              <p className="mt-1 leading-relaxed">{recoveryResult.engineering_explanation}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Restored Load"
              value={recoveryResult.restored_load_kw.toFixed(1)}
              unit="kW"
              subtitle={`${recoveryResult.restored_buses.length} downstream/energized buses`}
              tone="green"
            />
            <MetricCard
              label="Unrestored Load"
              value={recoveryResult.unrestored_load_kw.toFixed(1)}
              unit="kW"
              subtitle={`${recoveryResult.unrestored_buses.length} isolated bus(es)`}
              tone={recoveryResult.unrestored_load_kw > 0 ? 'red' : 'green'}
            />
            <MetricCard
              label="Losses After Reconfig"
              value={recoveryResult.losses_after_kw.toFixed(2)}
              unit="kW"
              subtitle={`Pre-fault baseline: ${recoveryResult.losses_before_kw.toFixed(2)} kW`}
              tone="amber"
            />
            <MetricCard
              label="Constraints Validated"
              value={recoveryResult.constraints_satisfied ? 'PASS' : 'VIOLATION'}
              subtitle={`V_min: ${recoveryResult.min_voltage_after_pu.toFixed(4)} pu · Radial: ${recoveryResult.radiality_preserved ? 'YES' : 'NO'}`}
              icon={recoveryResult.constraints_satisfied ? CheckCircle2 : AlertTriangle}
              tone={recoveryResult.constraints_satisfied ? 'green' : 'amber'}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="scada-panel p-4 lg:col-span-2">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Post-Reconfiguration Feeder Topology
              </h3>
              <NetworkDiagram
                topology={topology}
                loadFlowResult={recoveryResult.post_reconfig_loadflow}
                faultedBranchId={recoveryResult.faulted_branch_id}
                openBranches={recoveryResult.open_branches}
                restoredBuses={recoveryResult.restored_buses}
                sensorBuses={activeSensors}
                heightClass="h-[420px]"
              />
            </div>

            <div className="scada-panel space-y-4 p-4 text-xs">
              <div>
                <h3 className="mb-2 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  Switching Sequence
                </h3>
                <ul className="space-y-2 font-mono-num">
                  {recoveryResult.switching_operations.map((op, i) => (
                    <li
                      key={i}
                      className="scada-subpanel flex items-center justify-between px-3 py-2 text-[11px]"
                    >
                      <span
                        className={
                          op.action === 'OPEN' ? 'text-red-300' : 'text-emerald-300'
                        }
                      >
                        {i + 1}. {op.action} {op.branch_id}
                      </span>
                      <span className="text-slate-400">
                        ({op.from_bus}–{op.to_bus})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Restored Downstream Buses
                </h4>
                <div className="flex flex-wrap gap-1 font-mono-num text-[11px]">
                  {recoveryResult.downstream_restored_buses.length > 0 ? (
                    recoveryResult.downstream_restored_buses.map((b) => (
                      <span
                        key={b}
                        className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300"
                      >
                        {b}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-500">None restored via backfeed</span>
                  )}
                </div>
              </div>

              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Unrestored / De-energized Buses
                </h4>
                <div className="flex flex-wrap gap-1 font-mono-num text-[11px]">
                  {recoveryResult.unrestored_buses.length > 0 ? (
                    recoveryResult.unrestored_buses.map((b) => (
                      <span
                        key={b}
                        className="rounded border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-red-300"
                      >
                        {b}
                      </span>
                    ))
                  ) : (
                    <span className="text-emerald-400">0 unrestored buses (100% service)</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="scada-panel p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
              Voltage Profile Before vs After Reconfiguration (pu L-N)
            </h3>
            <VoltageProfileChart
              buses={recoveryResult.pre_reconfig_loadflow?.buses || []}
              comparisonBuses={recoveryResult.post_reconfig_loadflow?.buses || []}
              height={250}
            />
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Network Recovery Not Evaluated"
          description="Choose a faulted branch above and click EVALUATE RECOVERY to isolate the faulted zone and test alternative switching configurations in OpenDSS."
        />
      )}
    </div>
  );
}
