import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Gauge,
  GitBranch,
  GitCompare,
  Play,
  Radar,
  Zap,
} from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { StatusBadge } from '../components/StatusBadge';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { CurrentProfileChart, VoltageProfileChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function OverviewPage({
  topology,
  loadFlowResult,
  faultResult,
  localizationResult,
  sensorResult,
  activeSensors,
  networkStatus,
  recentEvents,
  simulationHistory = [],
  loading,
  onRunLoadFlow,
  onNavigate,
}) {
  const [runAId, setRunAId] = useState('');
  const [runBId, setRunBId] = useState('');

  const effRunA = useMemo(() => {
    if (runAId && simulationHistory.some((h) => h.simulation_id === runAId)) return runAId;
    return simulationHistory[0]?.simulation_id || '';
  }, [runAId, simulationHistory]);

  const effRunB = useMemo(() => {
    if (runBId && simulationHistory.some((h) => h.simulation_id === runBId)) return runBId;
    return simulationHistory[1]?.simulation_id || simulationHistory[0]?.simulation_id || '';
  }, [runBId, simulationHistory]);

  const runA = simulationHistory.find((h) => h.simulation_id === effRunA) || null;
  const runB = simulationHistory.find((h) => h.simulation_id === effRunB) || null;
  const summary = loadFlowResult?.summary;
  const buses = loadFlowResult?.buses || [];
  const branches = loadFlowResult?.branches || [];

  const totalBuses = summary?.total_buses ?? topology?.bus_count ?? '—';
  const totalBranches = summary?.total_branches ?? topology?.branch_count ?? '—';
  const activeSensorCount = activeSensors?.length ?? 0;
  const detectedFaultsCount = recentEvents.filter((e) => e.kind === 'FAULT').length;
  const avgVoltage = summary ? summary.avg_bus_voltage_pu.toFixed(4) : '—';
  const loadingPct = summary ? summary.network_loading_pct.toFixed(1) : '—';

  const statusTone =
    networkStatus === 'FAULT DETECTED'
      ? 'red'
      : networkStatus === 'WARNING'
      ? 'amber'
      : 'green';

  const faultedBranchId = faultResult?.fault_config?.branch_id || null;
  const faultAlpha = faultResult?.fault_config?.alpha;
  const estimatedBranchId = localizationResult?.estimated_branch_id || null;
  const estimatedAlpha = localizationResult?.estimated_alpha;

  const voltageCompareBuses = faultResult?.fault_snapshot?.buses || null;

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Overview Dashboard"
        summary="Live control-room summary of the active feeder's health, voltages, currents, sensors, and recent simulations."
        steps={[
          'When the page opens, it automatically runs an OpenDSS Load Flow so you can see normal voltages and currents.',
          'Check the top Network Status badge: GREEN = NORMAL, AMBER = WARNING (<0.95 pu), RED = FAULT DETECTED.',
          'Click any bus or line on the diagram to inspect its numbers, or scroll down to compare simulation runs side by side.',
        ]}
      />
      {/* Top Action Bar */}
      <div className="scada-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <StatusBadge status={networkStatus} />
          <div className="text-xs text-slate-300">
            {summary ? (
              <span>
                Feeder Loss:{' '}
                <strong className="font-mono-num text-cyan-300">
                  {summary.total_loss_kw.toFixed(2)} kW
                </strong>{' '}
                ({summary.loss_pct.toFixed(2)}%) · Min Voltage:{' '}
                <strong className="font-mono-num text-amber-300">
                  {summary.min_bus_voltage_pu.toFixed(4)} pu
                </strong>{' '}
                at Bus <span className="font-mono-num">{summary.min_bus_id}</span>
              </span>
            ) : (
              <span>
                Execute an OpenDSS load-flow solve to populate live feeder telemetry and profile charts.
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRunLoadFlow}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{loading ? 'Solving...' : 'Run Load Flow'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('digital_twin')}
            className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-200 transition hover:bg-cyan-500/20"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Digital Twin</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('fault_localization')}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-red-200 transition hover:bg-red-500/20"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Fault Lab</span>
          </button>
        </div>
      </div>

      {/* Top 6 Metric Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <MetricCard
          label="Network Status"
          value={networkStatus}
          subtitle={
            summary
              ? `${summary.voltage_violations_count} voltage warning(s)`
              : 'Awaiting simulation'
          }
          icon={Activity}
          tone={statusTone}
          tooltip="Derived dynamically from OpenDSS bus voltage limits (0.95–1.05 pu), branch thermal limits, and fault detector state."
        />
        <MetricCard
          label="Total Buses"
          value={totalBuses}
          subtitle={topology ? `${topology.base_kv_ll} kV nominal` : '—'}
          icon={Cpu}
          tone="blue"
        />
        <MetricCard
          label="Total Branches"
          value={totalBranches}
          subtitle={
            topology?.tie_switches?.length
              ? `${topology.tie_switches.length} normally-open ties`
              : 'Radial feeder branches'
          }
          icon={GitBranch}
          tone="cyan"
        />
        <MetricCard
          label="Active Sensors"
          value={activeSensorCount}
          subtitle={
            sensorResult
              ? `${sensorResult.optimized?.coverage_pct?.toFixed(1) ?? '—'}% observability`
              : 'Configured monitoring nodes'
          }
          icon={Radar}
          tone="cyan"
        />
        <MetricCard
          label="Detected Faults"
          value={detectedFaultsCount}
          subtitle={
            localizationResult
              ? `Last: ${localizationResult.estimated_branch_id} (${localizationResult.localization_error_km.toFixed(3)} km err)`
              : 'No fault events in session'
          }
          icon={AlertTriangle}
          tone={detectedFaultsCount > 0 ? 'red' : 'green'}
        />
        <MetricCard
          label="Average Voltage"
          value={avgVoltage}
          unit={summary ? 'pu' : ''}
          subtitle={
            summary
              ? `Loading: ${loadingPct}% peak thermal`
              : 'Run load flow to compute'
          }
          icon={Gauge}
          tone="blue"
          tooltip="Mean line-to-neutral per-unit bus voltage across all energized buses."
        />
      </div>

      {/* Distribution Network Overview Diagram */}
      <div className="scada-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Distribution Network Overview — Single-Line Diagram
            </h2>
            <p className="text-[11px] text-slate-400">
              Live topology state with sensor placements, ANSI voltage coloring, and active power flow direction
            </p>
          </div>
          {summary && (
            <div className="font-mono-num flex items-center gap-4 text-xs text-slate-300">
              <span>
                P_load: <strong className="text-cyan-300">{summary.total_load_kw.toFixed(1)} kW</strong>
              </span>
              <span>
                Q_load: <strong className="text-cyan-300">{summary.total_load_kvar.toFixed(1)} kvar</strong>
              </span>
              <span>
                Max Loading: <strong className="text-amber-300">{loadingPct}%</strong>
              </span>
            </div>
          )}
        </div>
        {topology ? (
          <NetworkDiagram
            topology={topology}
            loadFlowResult={faultResult?.fault_snapshot || loadFlowResult}
            faultedBranchId={faultedBranchId}
            faultAlpha={faultAlpha}
            estimatedBranchId={estimatedBranchId}
            estimatedAlpha={estimatedAlpha}
            sensorBuses={activeSensors}
            heightClass="h-[400px]"
          />
        ) : (
          <EmptyEngineState
            title="Waiting for Topology Metadata"
            description="Connecting to FastAPI/OpenDSS backend..."
            actionLabel="Retry Load Flow"
            onAction={onRunLoadFlow}
            loading={loading}
          />
        )}
      </div>

      {/* Voltage & Current Profile Charts */}
      {buses.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="scada-panel p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Bus Voltage Profile (pu L-N)
              </h3>
              <span className="font-mono-num text-[11px] text-slate-400">
                ANSI Limits: 0.95 – 1.05 pu
              </span>
            </div>
            <VoltageProfileChart
              buses={buses}
              comparisonBuses={voltageCompareBuses}
              height={250}
            />
          </div>

          <div className="scada-panel p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Branch Current Profile (RMS Amperes)
              </h3>
              <span className="font-mono-num text-[11px] text-slate-400">
                Peak Loading: {loadingPct}%
              </span>
            </div>
            <CurrentProfileChart branches={branches} height={250} />
          </div>
        </div>
      ) : (
        <EmptyEngineState
          title="No OpenDSS Simulation Data Yet"
          description="Click RUN LOAD FLOW to solve the distribution network with OpenDSSDirect and display live voltage and current profiles."
          actionLabel="Run Load Flow"
          onAction={onRunLoadFlow}
          loading={loading}
        />
      )}

      {/* Bottom Telemetry Grid: Fault Events, Sensor Health, Latest Simulation & Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Recent Fault Events */}
        <div className="scada-panel p-4">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Zap className="h-4 w-4 text-red-400" />
            <span>Recent Fault Events</span>
          </h3>
          {recentEvents.filter((e) => e.kind === 'FAULT').length === 0 ? (
            <div className="scada-subpanel p-4 text-center text-xs text-slate-500">
              No fault scenarios executed in this session.
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {recentEvents
                .filter((e) => e.kind === 'FAULT')
                .slice(0, 6)
                .map((ev, idx) => (
                  <div
                    key={idx}
                    className="scada-subpanel flex items-start justify-between gap-2 p-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-red-300">{ev.title}</div>
                      <div className="text-[11px] text-slate-400">{ev.detail}</div>
                    </div>
                    <span className="font-mono-num shrink-0 text-[10px] text-slate-500">
                      {ev.timestamp}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Sensor Health & Network Loading */}
        <div className="scada-panel p-4">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Radar className="h-4 w-4 text-cyan-400" />
            <span>Sensor Health &amp; Feeder Loading</span>
          </h3>
          <div className="space-y-3 text-xs">
            <div className="scada-subpanel p-3">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Active Telemetry Nodes</span>
                <span className="font-mono-num font-semibold text-emerald-400">
                  {activeSensors.length} / {activeSensors.length} ONLINE
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeSensors.map((b) => (
                  <span
                    key={b}
                    className="font-mono-num inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-300"
                  >
                    <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400" />
                    Bus {b}
                  </span>
                ))}
              </div>
            </div>

            <div className="scada-subpanel p-3">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Network Loading Percentage</span>
                <span className="font-mono-num font-semibold text-slate-100">
                  {summary ? `${summary.network_loading_pct.toFixed(1)}%` : '—'}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    (summary?.network_loading_pct || 0) > 85
                      ? 'bg-amber-400'
                      : 'bg-cyan-400'
                  }`}
                  style={{
                    width: `${Math.min(100, summary?.network_loading_pct || 0)}%`,
                  }}
                />
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-slate-400 font-mono-num">
                <span>Substation Gen: {summary ? `${summary.total_gen_kw.toFixed(1)} kW` : '—'}</span>
                <span>Losses: {summary ? `${summary.total_loss_kw.toFixed(2)} kW` : '—'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Activity Log */}
        <div className="scada-panel p-4">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Clock className="h-4 w-4 text-blue-400" />
            <span>Recent Engineering Activity</span>
          </h3>
          {recentEvents.length === 0 ? (
            <div className="scada-subpanel p-4 text-center text-xs text-slate-500">
              System ready. Simulation and analysis logs will appear here.
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {recentEvents.slice(0, 8).map((ev, idx) => (
                <div
                  key={idx}
                  className="scada-subpanel flex items-start justify-between gap-2 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium text-slate-200">{ev.title}</div>
                    <div className="text-[11px] text-slate-400">{ev.detail}</div>
                  </div>
                  <span className="font-mono-num shrink-0 text-[10px] text-slate-500">
                    {ev.timestamp}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Simulation History & Side-by-Side Run Comparison */}
      <div className="scada-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#192b45] pb-2">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-cyan-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Simulation History &amp; Run Comparison ({simulationHistory.length} isolated runs)
            </h3>
          </div>
          {simulationHistory.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={effRunA}
                onChange={(e) => setRunAId(e.target.value)}
                className="font-mono-num rounded border border-[#24395a] bg-[#0a1322] px-2 py-1 text-[11px] text-cyan-200"
              >
                {simulationHistory.map((h) => (
                  <option key={h.simulation_id} value={h.simulation_id}>
                    Run A: {h.simulation_id} ({h.run_kind})
                  </option>
                ))}
              </select>
              <span className="text-slate-500">vs</span>
              <select
                value={effRunB}
                onChange={(e) => setRunBId(e.target.value)}
                className="font-mono-num rounded border border-[#24395a] bg-[#0a1322] px-2 py-1 text-[11px] text-amber-200"
              >
                {simulationHistory.map((h) => (
                  <option key={h.simulation_id} value={h.simulation_id}>
                    Run B: {h.simulation_id} ({h.run_kind})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {runA ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1d304e] text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Metric / Field</th>
                  <th className="px-3 py-2 text-cyan-300">Run A ({runA.simulation_id})</th>
                  {runB && <th className="px-3 py-2 text-amber-300">Run B ({runB.simulation_id})</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#15243b] font-mono-num">
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-400">Run Kind / Network</td>
                  <td className="px-3 py-1.5">{runA.run_kind} · {runA.network_id}</td>
                  {runB && <td className="px-3 py-1.5">{runB.run_kind} · {runB.network_id}</td>}
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-400">Load Multiplier</td>
                  <td className="px-3 py-1.5">{Math.round((runA.load_multiplier || 1) * 100)}%</td>
                  {runB && <td className="px-3 py-1.5">{Math.round((runB.load_multiplier || 1) * 100)}%</td>}
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-400">Total Load / Losses (kW)</td>
                  <td className="px-3 py-1.5">
                    {runA.total_load_kw !== null ? `${runA.total_load_kw.toFixed(1)} / ${runA.total_loss_kw?.toFixed(2)}` : '—'}
                  </td>
                  {runB && (
                    <td className="px-3 py-1.5">
                      {runB.total_load_kw !== null ? `${runB.total_load_kw.toFixed(1)} / ${runB.total_loss_kw?.toFixed(2)}` : '—'}
                    </td>
                  )}
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-400">Min Bus Voltage (pu)</td>
                  <td className="px-3 py-1.5">{runA.min_bus_voltage_pu !== null ? runA.min_bus_voltage_pu.toFixed(4) : '—'}</td>
                  {runB && <td className="px-3 py-1.5">{runB.min_bus_voltage_pu !== null ? runB.min_bus_voltage_pu.toFixed(4) : '—'}</td>}
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-400">Fault / Localization</td>
                  <td className="px-3 py-1.5">
                    {runA.fault_type ? `${runA.fault_type} on ${runA.fault_branch_id} → Est ${runA.estimated_branch_id || '—'} (${runA.localization_error_km?.toFixed(3) ?? '—'} km)` : 'No fault'}
                  </td>
                  {runB && (
                    <td className="px-3 py-1.5">
                      {runB.fault_type ? `${runB.fault_type} on ${runB.fault_branch_id} → Est ${runB.estimated_branch_id || '—'} (${runB.localization_error_km?.toFixed(3) ?? '—'} km)` : 'No fault'}
                    </td>
                  )}
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="scada-subpanel p-3 text-center text-xs text-slate-500">
            Simulation runs will appear here for side-by-side comparison.
          </div>
        )}
      </div>
    </div>
  );
}
