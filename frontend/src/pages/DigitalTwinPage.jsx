import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  Filter,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  StepForward,
} from 'lucide-react';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { MetricCard } from '../components/MetricCard';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';
import { gridApi } from '../services/api';

export function DigitalTwinPage({
  topology,
  selectedNetworkId,
  activeSensors,
  loadFlowResult,
  faultResult,
  recoveryResult,
  onStepLoadFlow,
}) {
  const [twinNetwork, setTwinNetwork] = useState(null);
  const [twinState, setTwinState] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('ALL');
  const [selectedBusId, setSelectedBusId] = useState(null);
  const [selectedBranchId, setSelectedBranchId] = useState(null);
  const [selectedSensorBus, setSelectedSensorBus] = useState(null);

  const [autoStepping, setAutoStepping] = useState(false);
  const [stepMultiplier, setStepMultiplier] = useState(1.0);

  const refreshTwin = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [netRes, stateRes] = await Promise.all([
        gridApi.getDigitalTwinNetwork(selectedNetworkId),
        gridApi.getDigitalTwinState(selectedNetworkId, null, activeSensors),
      ]);
      setTwinNetwork(netRes);
      setTwinState(stateRes);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedNetworkId, activeSensors]);

  useEffect(() => {
    let active = true;
    async function sync() {
      try {
        const [netRes, stateRes] = await Promise.all([
          gridApi.getDigitalTwinNetwork(selectedNetworkId),
          gridApi.getDigitalTwinState(selectedNetworkId, null, activeSensors),
        ]);
        if (!active) return;
        setTwinNetwork(netRes);
        setTwinState(stateRes);
        setError(null);
      } catch (err) {
        if (active) setError(err.message);
      }
    }
    sync();
    return () => {
      active = false;
    };
  }, [selectedNetworkId, loadFlowResult, faultResult, recoveryResult, activeSensors]);

  // Live sequential OpenDSS stepping loop when Auto-Step is enabled
  useEffect(() => {
    if (!autoStepping) return;
    const sequence = [0.85, 0.95, 1.0, 1.1, 1.2, 1.3, 1.4, 1.15];
    const timer = setInterval(() => {
      setStepMultiplier((prev) => {
        const idx = sequence.findIndex((v) => Math.abs(v - prev) < 0.02);
        const nextVal = sequence[(idx + 1) % sequence.length];
        onStepLoadFlow(nextVal);
        return nextVal;
      });
    }, 3500);
    return () => clearInterval(timer);
  }, [autoStepping, onStepLoadFlow]);

  const branchVisualStates = useMemo(() => {
    if (!twinState?.branches) return null;
    const map = {};
    for (const br of twinState.branches) {
      map[br.branch_id] = br.visual_state;
    }
    return map;
  }, [twinState]);

  // Compute filter dimming sets
  const { dimmedBusIds, dimmedBranchIds } = useMemo(() => {
    if (!twinState || filterMode === 'ALL') {
      return { dimmedBusIds: null, dimmedBranchIds: null };
    }
    const dimBus = new Set();
    const dimBr = new Set();
    const sensorSet = new Set(twinState.sensor_buses || []);

    for (const b of twinState.buses || []) {
      let keep = true;
      if (filterMode === 'WARNINGS_AND_FAULTS') {
        keep = b.violation !== 'NONE' || !b.energized;
      } else if (filterMode === 'HIGH_RISK') {
        keep = b.violation === 'UNDERVOLTAGE_CRIT';
      } else if (filterMode === 'SENSORS_ONLY') {
        keep = sensorSet.has(b.bus_id);
      } else if (filterMode === 'LOADS') {
        keep = b.load_kw > 0;
      } else if (filterMode === 'SWITCHES_AND_TIES') {
        keep = false;
      }
      if (!keep) dimBus.add(b.bus_id);
    }

    for (const br of twinState.branches || []) {
      const vs = branchVisualStates?.[br.branch_id] || br.visual_state;
      let keep = true;
      if (filterMode === 'WARNINGS_AND_FAULTS') {
        keep = vs === 'WARNING' || vs === 'FAULT' || vs === 'HIGH_RISK';
      } else if (filterMode === 'HIGH_RISK') {
        keep = vs === 'HIGH_RISK' || vs === 'FAULT';
      } else if (filterMode === 'SENSORS_ONLY') {
        keep = sensorSet.has(br.from_bus) || sensorSet.has(br.to_bus);
      } else if (filterMode === 'LOADS') {
        keep = false;
      } else if (filterMode === 'SWITCHES_AND_TIES') {
        keep = br.kind === 'Switch' || br.kind === 'TieSwitch' || br.normally_open || br.is_open;
      }
      if (!keep) dimBr.add(br.branch_id);
    }

    return { dimmedBusIds: dimBus, dimmedBranchIds: dimBr };
  }, [twinState, filterMode, branchVisualStates]);

  // Search jump handler
  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q || !twinState) return;
    const foundBus = (twinState.buses || []).find((b) => b.bus_id.toLowerCase() === q);
    if (foundBus) {
      setSelectedBusId(foundBus.bus_id);
      setSelectedBranchId(null);
      setSelectedSensorBus(
        (twinState.sensor_buses || []).includes(foundBus.bus_id) ? foundBus.bus_id : null
      );
      return;
    }
    const foundBranch = (twinState.branches || []).find(
      (br) => br.branch_id.toLowerCase() === q
    );
    if (foundBranch) {
      setSelectedBranchId(foundBranch.branch_id);
      setSelectedBusId(null);
      setSelectedSensorBus(null);
    }
  };

  const selectedSensorData = useMemo(() => {
    if (!selectedSensorBus || !twinState?.sensors) return null;
    return twinState.sensors.find((s) => s.bus_id === selectedSensorBus) || null;
  }, [selectedSensorBus, twinState]);

  const summary = twinState?.summary;

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Interactive Digital Twin"
        summary="A live visual replica of the simulated power grid with color-coded health, search, filters, and step-by-step playback."
        steps={[
          'Use the Search box (e.g. type 18 or L6 and click Find) or the Filter dropdown to isolate warnings, sensors, or switches.',
          'Click any blue "S" badge on a bus (or a Sensor Card below) to see exact phase voltage and current readings.',
          'Click Step Load or Auto-Step Live to watch real OpenDSS power-flow updates animate across the twin.',
        ]}
      />
      {/* Simulation Disclaimer + Controls */}
      <div className="scada-panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#192b45] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-md bg-blue-600/20 p-2 text-cyan-400">
              <Cpu className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                Interactive Distribution Digital Twin ({twinState?.network_name || selectedNetworkId})
              </h2>
              <p className="text-[11px] text-slate-400">
                {twinState?.simulation_disclaimer ||
                  'Simulation-driven Digital Twin synchronized to OpenDSS AC power flow (not physical utility SCADA).'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {twinState && <StatusBadge status={twinState.network_status} />}
            <span className="font-mono-num rounded border border-[#22385a] bg-[#0a1322] px-2.5 py-1 text-[11px] text-cyan-300">
              Mode: {twinState?.mode || 'SYNCING'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Search + Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="flex items-center">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search bus or branch (e.g. 18, L6)..."
                  className="w-56 rounded-l-md border border-[#24395a] bg-[#0a1322] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="submit"
                className="rounded-r-md border border-l-0 border-[#24395a] bg-[#13233c] px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-[#1a2f52]"
              >
                Find
              </button>
            </form>

            <div className="flex items-center gap-1.5 rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={filterMode}
                onChange={(e) => setFilterMode(e.target.value)}
                className="bg-transparent text-xs text-slate-200 outline-none"
              >
                <option value="ALL">All Topology Elements</option>
                <option value="WARNINGS_AND_FAULTS">Abnormal / Warning / Fault</option>
                <option value="HIGH_RISK">High Risk &amp; Faulted Only</option>
                <option value="SENSORS_ONLY">Monitoring Sensors</option>
                <option value="LOADS">Loaded Buses</option>
                <option value="SWITCHES_AND_TIES">Switches &amp; Tie Paths</option>
              </select>
            </div>
          </div>

          {/* Step Simulation & Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = stepMultiplier >= 1.4 ? 0.85 : Number((stepMultiplier + 0.1).toFixed(2));
                setStepMultiplier(next);
                onStepLoadFlow(next);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
            >
              <StepForward className="h-3.5 w-3.5" />
              <span>Step Load ({Math.round(stepMultiplier * 100)}%)</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoStepping((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                autoStepping
                  ? 'bg-amber-600 text-white hover:bg-amber-500'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              {autoStepping ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{autoStepping ? 'Pause Live Sim' : 'Auto-Step Live'}</span>
            </button>

            <button
              type="button"
              onClick={refreshTwin}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#24395a] bg-[#0d192b] px-3 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* Digital Twin Visual States Legend */}
        <div className="flex flex-wrap items-center gap-4 rounded border border-[#192b45] bg-[#08101c] px-3 py-2 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-emerald-500" /> NORMAL
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-yellow-400" /> WARNING
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-orange-500" /> HIGH RISK
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-red-500" /> FAULT
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-600 text-[8px] font-bold text-white">
              S
            </span>
            MONITORING SENSOR
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <MetricCard
            label="Feeder Load"
            value={summary.total_load_kw.toFixed(1)}
            unit="kW"
            subtitle={`Load Factor: ${Math.round((twinState?.load_multiplier || 1) * 100)}%`}
            tone="cyan"
          />
          <MetricCard
            label="Min Bus Voltage"
            value={summary.min_bus_voltage_pu.toFixed(4)}
            unit="pu"
            subtitle={`Bus ${summary.min_bus_id}`}
            tone={summary.min_bus_voltage_pu < 0.9 ? 'red' : summary.min_bus_voltage_pu < 0.95 ? 'amber' : 'green'}
          />
          <MetricCard
            label="Active Sensors"
            value={(twinState?.sensors || []).length}
            subtitle={`Transformers: ${(twinNetwork?.transformers || []).length} · Switches: ${(twinNetwork?.switches || []).length}`}
            tone="blue"
          />
          <MetricCard
            label="Supplied Loads"
            value={(twinState?.loads || []).filter((l) => l.energized).length}
            unit={`/ ${(twinState?.loads || []).length}`}
            subtitle={`Total Losses: ${summary.total_loss_kw.toFixed(2)} kW`}
            tone="green"
          />
          <MetricCard
            label="Peak Branch Loading"
            value={`${summary.network_loading_pct.toFixed(1)}%`}
            subtitle={`Simulation ID: ${twinState?.simulation_id || 'On-demand'}`}
            tone={summary.network_loading_pct > 90 ? 'amber' : 'cyan'}
          />
        </div>
      )}

      {/* Main Interactive Twin Canvas */}
      {topology && twinState ? (
        <div className="scada-panel p-4">
          <NetworkDiagram
            topology={topology}
            loadFlowResult={twinState}
            faultedBranchId={twinState.faulted_branch_id}
            faultAlpha={twinState.fault_alpha}
            estimatedBranchId={twinState.estimated_branch_id}
            estimatedAlpha={twinState.estimated_alpha}
            openBranches={twinState.open_branches || []}
            sensorBuses={twinState.sensor_buses || []}
            selectedBusId={selectedBusId}
            selectedBranchId={selectedBranchId}
            onSelectBus={(id) => {
              setSelectedBusId(id);
              setSelectedBranchId(null);
              if ((twinState.sensor_buses || []).includes(id)) {
                setSelectedSensorBus(id);
              } else {
                setSelectedSensorBus(null);
              }
            }}
            onSelectBranch={(id) => {
              setSelectedBranchId(id);
              setSelectedBusId(null);
              setSelectedSensorBus(null);
            }}
            onSelectSensor={(busId) => {
              setSelectedSensorBus(busId);
              setSelectedBusId(busId);
              setSelectedBranchId(null);
            }}
            branchVisualStates={branchVisualStates}
            dimmedBusIds={dimmedBusIds}
            dimmedBranchIds={dimmedBranchIds}
            digitalTwinMode
            heightClass="h-[500px]"
          />
        </div>
      ) : (
        <EmptyEngineState
          title="Synchronizing Digital Twin"
          description="Loading OpenDSS network model and live state..."
        />
      )}

      {/* Sensor Telemetry Bar + Selected Sensor Readings */}
      {twinState?.sensors && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="scada-panel p-4 lg:col-span-2">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
              <Radio className="h-4 w-4 text-blue-400" />
              <span>Monitoring Sensor Nodes (Click to Inspect Readings)</span>
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
              {twinState.sensors.map((s) => (
                <button
                  key={s.bus_id}
                  type="button"
                  onClick={() => {
                    setSelectedSensorBus(s.bus_id);
                    setSelectedBusId(s.bus_id);
                    setSelectedBranchId(null);
                  }}
                  className={`scada-subpanel p-2.5 text-left text-xs transition ${
                    selectedSensorBus === s.bus_id
                      ? 'border-blue-400 bg-blue-950/30'
                      : 'hover:border-cyan-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num font-bold text-blue-300">
                      Sensor @ Bus {s.bus_id}
                    </span>
                    <span
                      className={`font-mono-num rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                        s.sensor_status === 'FAULT_SENSED'
                          ? 'bg-red-500/20 text-red-300'
                          : s.sensor_status === 'WARNING'
                          ? 'bg-yellow-500/20 text-yellow-300'
                          : 'bg-blue-500/20 text-blue-300'
                      }`}
                    >
                      {s.sensor_status}
                    </span>
                  </div>
                  <div className="font-mono-num mt-1.5 flex justify-between text-[11px] text-slate-300">
                    <span>V_min: {s.v_min_pu.toFixed(4)} pu</span>
                    <span>I_max: {s.max_incident_current_amps.toFixed(1)} A</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="scada-panel p-4 text-xs">
            <h3 className="mb-3 flex items-center gap-2 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-blue-300">
              <Activity className="h-4 w-4" />
              <span>Selected Sensor Readings</span>
            </h3>
            {selectedSensorData ? (
              <div className="space-y-2 font-mono-num">
                <div className="flex justify-between">
                  <span className="text-slate-400">Sensor Bus</span>
                  <span className="font-bold text-blue-300">Bus {selectedSensorData.bus_id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Status</span>
                  <span className="text-cyan-300">{selectedSensorData.sensor_status}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Min / Avg Voltage</span>
                  <span>
                    {selectedSensorData.v_min_pu.toFixed(4)} / {selectedSensorData.v_avg_pu.toFixed(4)} pu
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Peak Incident Current</span>
                  <span className="text-amber-300">
                    {selectedSensorData.max_incident_current_amps.toFixed(2)} A
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Monitored Branches</span>
                  <span className="text-slate-200">
                    {selectedSensorData.incident_branches.join(', ')}
                  </span>
                </div>
                <div className="rounded border border-[#1a2c48] bg-[#0a1322] p-2 text-[11px]">
                  {['A', 'B', 'C'].map((ph) => {
                    const v = selectedSensorData.v_pu_phases?.[ph];
                    const ang = selectedSensorData.v_angle_deg_phases?.[ph];
                    if (v === null || v === undefined) return null;
                    return (
                      <div key={ph} className="flex justify-between">
                        <span className="text-slate-400">Ph {ph}</span>
                        <span>
                          {v.toFixed(4)} pu ∠ {ang.toFixed(1)}°
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-slate-500">
                Click any blue sensor badge (`S`) on the diagram or sensor card on the left to inspect live phase measurements.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
