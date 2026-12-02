import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, Table2 } from 'lucide-react';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { MetricCard } from '../components/MetricCard';
import { CurrentProfileChart, VoltageProfileChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function SimulatorPage({
  topology,
  networks,
  selectedNetworkId,
  onSelectNetwork,
  loadFlowResult,
  activeSensors,
  loading,
  onRunLoadFlow,
}) {
  const [loadMultiplier, setLoadMultiplier] = useState(1.0);
  const [selectedBusId, setSelectedBusId] = useState(null);
  const [selectedBranchId, setSelectedBranchId] = useState(null);
  const [activeTable, setActiveTable] = useState('buses');

  const summary = loadFlowResult?.summary;
  const buses = loadFlowResult?.buses || [];
  const branches = loadFlowResult?.branches || [];

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Network Simulator"
        summary="Solves AC power flow (like checking water pressure & flow across pipes) using OpenDSS."
        steps={[
          'Pick IEEE 33-Bus (large town network) or IEEE 13-Bus (unbalanced feeder) and adjust the Global Load slider (50%–150%).',
          'Click RUN LOAD FLOW to compute every bus voltage, phase angle, branch current, and kW power loss.',
          'Click any bus or branch in the diagram or tables below to inspect detailed L-N and L-L measurements.',
        ]}
      />
      {/* Control Strip */}
      <div className="scada-panel grid grid-cols-1 gap-4 p-4 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-4">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Distribution Network Model
          </label>
          <select
            value={selectedNetworkId}
            onChange={(e) => onSelectNetwork(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs font-medium text-slate-100 outline-none focus:border-blue-500"
          >
            {networks.map((net) => (
              <option key={net.id} value={net.id}>
                {net.name} ({net.bus_count} buses · {net.base_kv_ll} kV L-L)
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-4">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Global Load Multiplier</span>
            <span className="font-mono-num text-cyan-300">
              {Math.round(loadMultiplier * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            value={loadMultiplier}
            onChange={(e) => setLoadMultiplier(parseFloat(e.target.value))}
            className="mt-2.5 w-full accent-blue-500"
          />
          <div className="mt-0.5 flex justify-between font-mono-num text-[10px] text-slate-500">
            <span>50% (Light)</span>
            <span>100% (Nominal)</span>
            <span>150% (Peak)</span>
          </div>
        </div>

        <div className="flex justify-end lg:col-span-4">
          <button
            type="button"
            onClick={() => onRunLoadFlow(loadMultiplier)}
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 lg:w-auto"
          >
            <Play className="h-4 w-4" />
            <span>{loading ? 'Solving OpenDSS...' : 'RUN LOAD FLOW'}</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <MetricCard
            label="Substation Power"
            value={`${summary.total_gen_kw.toFixed(1)}`}
            unit="kW"
            subtitle={`Reactive: ${summary.total_gen_kvar.toFixed(1)} kvar`}
            tone="blue"
          />
          <MetricCard
            label="Active Load"
            value={`${summary.total_load_kw.toFixed(1)}`}
            unit="kW"
            subtitle={`Reactive: ${summary.total_load_kvar.toFixed(1)} kvar`}
            tone="cyan"
          />
          <MetricCard
            label="System Losses"
            value={`${summary.total_loss_kw.toFixed(2)}`}
            unit="kW"
            subtitle={`${summary.total_loss_kvar.toFixed(2)} kvar (${summary.loss_pct.toFixed(2)}%)`}
            tone="amber"
          />
          <MetricCard
            label="Min / Max Voltage"
            value={`${summary.min_bus_voltage_pu.toFixed(4)}`}
            unit="pu"
            subtitle={`Max: ${summary.max_bus_voltage_pu.toFixed(4)} pu (${summary.max_bus_id})`}
            tone={summary.min_bus_voltage_pu < 0.95 ? 'amber' : 'green'}
          />
          <MetricCard
            label="Voltage Violations"
            value={summary.voltage_violations_count}
            subtitle={`Solve time: ${loadFlowResult.execution_time_ms.toFixed(1)} ms (${loadFlowResult.iterations} iter)`}
            icon={summary.voltage_violations_count > 0 ? AlertTriangle : CheckCircle2}
            tone={summary.voltage_violations_count > 0 ? 'amber' : 'green'}
          />
        </div>
      )}

      {/* Interactive Single-Line Network Diagram */}
      <div className="scada-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Interactive Single-Line Feeder Diagram
            </h2>
            <p className="text-[11px] text-slate-400">
              Select any bus for L-N &amp; L-L phase voltages, or select a branch for RMS currents and power flow direction.
            </p>
          </div>
          {loadFlowResult && (
            <span className="font-mono-num rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300">
              Converged: {String(loadFlowResult.converged).toUpperCase()}
            </span>
          )}
        </div>
        {topology ? (
          <NetworkDiagram
            topology={topology}
            loadFlowResult={loadFlowResult}
            sensorBuses={activeSensors}
            selectedBusId={selectedBusId}
            selectedBranchId={selectedBranchId}
            onSelectBus={(id) => {
              setSelectedBusId(id);
              setSelectedBranchId(null);
            }}
            onSelectBranch={(id) => {
              setSelectedBranchId(id);
              setSelectedBusId(null);
            }}
            heightClass="h-[460px]"
          />
        ) : (
          <EmptyEngineState title="Loading Topology" description="Fetching feeder graph..." />
        )}
      </div>

      {/* Charts + Detailed Data Tables */}
      {loadFlowResult ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Bus Voltage Magnitudes (pu L-N)
              </h3>
              <VoltageProfileChart buses={buses} height={240} />
            </div>
            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Branch Peak Currents (A RMS)
              </h3>
              <CurrentProfileChart branches={branches} height={240} />
            </div>
          </div>

          <div className="scada-panel p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                <Table2 className="h-4 w-4 text-cyan-400" />
                <span>OpenDSS Tabular Measurements</span>
              </div>
              <div className="flex rounded-md border border-[#1e314f] bg-[#091220] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTable('buses')}
                  className={`rounded px-3 py-1 font-medium ${
                    activeTable === 'buses'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Bus Voltages ({buses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTable('branches')}
                  className={`rounded px-3 py-1 font-medium ${
                    activeTable === 'branches'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Branch Flows ({branches.length})
                </button>
              </div>
            </div>

            {activeTable === 'buses' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1d304e] text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Bus</th>
                      <th className="px-3 py-2">Base (kV L-L)</th>
                      <th className="px-3 py-2">Va (pu ∠°)</th>
                      <th className="px-3 py-2">Vb (pu ∠°)</th>
                      <th className="px-3 py-2">Vc (pu ∠°)</th>
                      <th className="px-3 py-2">V_AB (kV)</th>
                      <th className="px-3 py-2">Load (kW/kvar)</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#15243b] font-mono-num">
                    {buses.map((b) => (
                      <tr
                        key={b.bus_id}
                        onClick={() => {
                          setSelectedBusId(b.bus_id);
                          setSelectedBranchId(null);
                        }}
                        className="cursor-pointer hover:bg-[#122138]"
                      >
                        <td className="px-3 py-2 font-semibold text-cyan-300">{b.bus_id}</td>
                        <td className="px-3 py-2 text-slate-300">{b.base_kv_ll.toFixed(2)}</td>
                        {['A', 'B', 'C'].map((ph) => (
                          <td key={ph} className="px-3 py-2 text-slate-200">
                            {b.v_pu_phases?.[ph] !== null && b.v_pu_phases?.[ph] !== undefined
                              ? `${b.v_pu_phases[ph].toFixed(4)} ∠${b.v_angle_deg_phases[ph].toFixed(1)}°`
                              : '—'}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-slate-300">
                          {b.v_ll_kv?.AB !== null && b.v_ll_kv?.AB !== undefined
                            ? b.v_ll_kv.AB.toFixed(3)
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-300">
                          {b.load_kw.toFixed(1)} / {b.load_kvar.toFixed(1)}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              b.violation === 'NONE'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : b.violation === 'UNDERVOLTAGE_CRIT'
                                ? 'bg-red-500/15 text-red-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {b.violation}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1d304e] text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Branch</th>
                      <th className="px-3 py-2">From → To</th>
                      <th className="px-3 py-2">Ia / Ib / Ic (A)</th>
                      <th className="px-3 py-2">P (kW)</th>
                      <th className="px-3 py-2">Q (kvar)</th>
                      <th className="px-3 py-2">Loss (kW)</th>
                      <th className="px-3 py-2">Loading</th>
                      <th className="px-3 py-2">Direction</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#15243b] font-mono-num">
                    {branches.map((br) => (
                      <tr
                        key={br.branch_id}
                        onClick={() => {
                          setSelectedBranchId(br.branch_id);
                          setSelectedBusId(null);
                        }}
                        className="cursor-pointer hover:bg-[#122138]"
                      >
                        <td className="px-3 py-2 font-semibold text-cyan-300">{br.branch_id}</td>
                        <td className="px-3 py-2 text-slate-300">
                          {br.from_bus} → {br.to_bus}
                        </td>
                        <td className="px-3 py-2 text-slate-200">
                          {['A', 'B', 'C']
                            .map((ph) =>
                              br.i_amps_phases?.[ph] !== null &&
                              br.i_amps_phases?.[ph] !== undefined
                                ? br.i_amps_phases[ph].toFixed(1)
                                : '-'
                            )
                            .join(' / ')}
                        </td>
                        <td className="px-3 py-2 text-slate-200">{br.p_kw.toFixed(1)}</td>
                        <td className="px-3 py-2 text-slate-300">{br.q_kvar.toFixed(1)}</td>
                        <td className="px-3 py-2 text-amber-300">{br.loss_kw.toFixed(2)}</td>
                        <td className="px-3 py-2 text-slate-200">{br.loading_pct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-slate-400">
                          {br.is_open ? 'OPEN' : br.power_flow_direction}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Load Flow Not Executed"
          description="Click RUN LOAD FLOW above to execute OpenDSS AC power flow and inspect per-phase bus voltages, branch currents, active/reactive power, and losses."
          actionLabel="Run Load Flow"
          onAction={() => onRunLoadFlow(loadMultiplier)}
          loading={loading}
        />
      )}
    </div>
  );
}
