import React, { useMemo } from 'react';
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  getSmoothStepPath,
} from '@xyflow/react';
import { Activity, AlertTriangle, Radio, Zap } from 'lucide-react';
import { useTheme } from '../context/themeContext';

function BusNode({ data, selected }) {
  const { isDark } = useTheme();
  const {
    busId,
    isSource,
    vAvgPu,
    vMinPu,
    energized,
    violation,
    hasSensor,
    isFaultAdjacent,
    isRestored,
    isDimmed,
    loadKw,
    criticalCategory,
    isAffectedLoad,
    digitalTwinMode,
    onSelectSensor,
  } = data;

  let ringClass = isDark
    ? 'border-[#253c5e] bg-[#0d192b] text-slate-200'
    : 'border-slate-300 bg-white text-slate-800 shadow-sm';
  let statusDot = 'bg-slate-500';

  if (energized === false) {
    ringClass = isDark
      ? 'border-slate-700 bg-slate-900/90 text-slate-500 opacity-75'
      : 'border-slate-300 bg-slate-200 text-slate-500 opacity-75';
    statusDot = 'bg-slate-600';
  } else if (isFaultAdjacent || violation === 'UNDERVOLTAGE_CRIT') {
    ringClass = isDark
      ? 'border-red-500 bg-red-950/50 text-red-100 shadow-[0_0_12px_rgba(239,68,68,0.35)]'
      : 'border-red-500 bg-red-50 text-red-900 shadow-sm';
    statusDot = 'bg-red-500';
  } else if (isAffectedLoad && criticalCategory === 'Critical') {
    ringClass = isDark
      ? 'border-rose-400 bg-rose-950/50 text-rose-100 ring-1 ring-rose-400/60'
      : 'border-rose-500 bg-rose-50 text-rose-900 ring-1 ring-rose-400';
    statusDot = 'bg-rose-400';
  } else if (violation === 'UNDERVOLTAGE_WARN' || violation === 'OVERVOLTAGE') {
    ringClass = digitalTwinMode
      ? isDark
        ? 'border-yellow-400 bg-yellow-950/40 text-yellow-100'
        : 'border-amber-500 bg-yellow-50 text-amber-950'
      : isDark
      ? 'border-amber-500 bg-amber-950/40 text-amber-100'
      : 'border-amber-500 bg-amber-50 text-amber-900';
    statusDot = digitalTwinMode ? 'bg-yellow-400' : 'bg-amber-400';
  } else if (isRestored) {
    ringClass = isDark
      ? 'border-cyan-400 bg-cyan-950/40 text-cyan-100'
      : 'border-cyan-600 bg-cyan-50 text-cyan-950';
    statusDot = 'bg-cyan-400';
  } else if (vAvgPu !== null && vAvgPu !== undefined) {
    ringClass = isDark
      ? 'border-emerald-500/70 bg-[#0d1d2d] text-slate-100'
      : 'border-emerald-500 bg-emerald-50/70 text-slate-900 shadow-sm';
    statusDot = 'bg-emerald-400';
  }

  return (
    <div
      className={`relative min-w-[78px] rounded-md border-2 px-2 py-1.5 text-center transition-all ${ringClass} ${
        selected
          ? isDark
            ? 'ring-2 ring-blue-400 ring-offset-1 ring-offset-[#060b14]'
            : 'ring-2 ring-blue-500 ring-offset-1 ring-offset-slate-100'
          : ''
      } ${isDimmed ? 'opacity-25' : ''}`}
    >
      <Handle type="target" position={Position.Left} className="!h-1.5 !w-1.5 !bg-cyan-400/70 !border-0" />
      <Handle type="source" position={Position.Right} className="!h-1.5 !w-1.5 !bg-cyan-400/70 !border-0" />
      <Handle type="target" id="top" position={Position.Top} className="!h-1.5 !w-1.5 !bg-cyan-400/70 !border-0" />
      <Handle type="source" id="bottom" position={Position.Bottom} className="!h-1.5 !w-1.5 !bg-cyan-400/70 !border-0" />

      {hasSensor && (
        <button
          type="button"
          onClick={(e) => {
            if (onSelectSensor) {
              e.stopPropagation();
              onSelectSensor(busId);
            }
          }}
          title="Monitored Sensor Installed (Click to inspect readings)"
          className={`absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full border text-[9px] font-bold text-white shadow ${
            digitalTwinMode
              ? 'border-blue-300 bg-blue-600 hover:bg-blue-500'
              : 'border-cyan-300 bg-cyan-600'
          }`}
        >
          S
        </button>
      )}

      {isSource && (
        <span
          title="Substation Source"
          className="absolute -left-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full border border-blue-300 bg-blue-600 text-white"
        >
          <Zap className="h-2.5 w-2.5" />
        </span>
      )}

      <div className="flex items-center justify-center gap-1">
        <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
        <span className="font-mono-num text-[11px] font-bold tracking-tight">
          {busId}
        </span>
      </div>

      {vMinPu !== null && vMinPu !== undefined ? (
        <div className="font-mono-num mt-0.5 text-[10px] text-cyan-300">
          {vMinPu.toFixed(3)} pu
        </div>
      ) : (
        <div className="font-mono-num mt-0.5 text-[9px] text-slate-500">
          {isSource ? 'SRC' : 'BUS'}
        </div>
      )}

      {digitalTwinMode && loadKw > 0 && (
        <div className="font-mono-num mt-0.5 text-[9px] text-slate-400">
          {loadKw.toFixed(0)} kW
        </div>
      )}
    </div>
  );
}

function BranchEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
  selected,
}) {
  const { isDark } = useTheme();
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 6,
  });

  const isFaulted = data?.isFaulted;
  const isEstimated = data?.isEstimated;
  const isOpen = data?.isOpen;
  const isOverloaded = data?.isOverloaded;
  const isIsolated = data?.isIsolated;
  const twinState = data?.twinVisualState;
  const heatmapEntry = data?.heatmapEntry;
  const isDimmed = data?.isDimmed;

  let stroke = isDark ? '#38bdf8' : '#0284c7';
  let strokeWidth = 2.2;
  let strokeDasharray = undefined;

  if (heatmapEntry) {
    stroke = heatmapEntry.stroke || '#10b981';
    strokeWidth = heatmapEntry.rank <= 5 ? 3.5 : 2.2;
    if (isOpen) strokeDasharray = '5 5';
  } else if (twinState) {
    if (twinState === 'FAULT') {
      stroke = '#ef4444';
      strokeWidth = 4;
    } else if (twinState === 'HIGH_RISK') {
      stroke = '#f97316';
      strokeWidth = 3.2;
    } else if (twinState === 'WARNING') {
      stroke = '#eab308';
      strokeWidth = 2.8;
    } else if (twinState === 'OPEN') {
      stroke = '#64748b';
      strokeWidth = 1.8;
      strokeDasharray = '5 5';
    } else {
      stroke = '#10b981';
      strokeWidth = 2.4;
    }
  } else if (isFaulted) {
    stroke = '#ef4444';
    strokeWidth = 4;
  } else if (isEstimated) {
    stroke = '#f59e0b';
    strokeWidth = 3.2;
    strokeDasharray = '6 3';
  } else if (isOpen || isIsolated) {
    stroke = '#64748b';
    strokeWidth = 1.8;
    strokeDasharray = '5 5';
  } else if (isOverloaded) {
    stroke = '#f59e0b';
    strokeWidth = 3;
  } else if (data?.isTieClosed) {
    stroke = isDark ? '#22d3ee' : '#0891b2';
    strokeWidth = 2.8;
  }

  if (selected) {
    strokeWidth += 1.4;
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity: isDimmed ? 0.18 : isOpen && !isFaulted && !isEstimated ? 0.65 : 0.95,
        }}
      />
      {(isFaulted || isEstimated || isOpen || selected || data?.showLabel || (heatmapEntry && heatmapEntry.rank <= 5)) && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'none',
            }}
            className={`rounded px-1.5 py-0.5 font-mono-num text-[9px] font-semibold shadow ${
              isFaulted
                ? 'border border-red-400 bg-red-600 text-white'
                : heatmapEntry && heatmapEntry.rank === 1
                ? 'border border-red-400 bg-red-700 text-white'
                : heatmapEntry && heatmapEntry.rank <= 5
                ? 'border border-amber-400 bg-slate-900/95 text-amber-200'
                : isEstimated
                ? 'border border-amber-400 bg-amber-600 text-white'
                : isOpen
                ? 'border border-slate-600 bg-slate-800/95 text-slate-300'
                : 'border border-blue-400/60 bg-[#0d192b]/95 text-cyan-200'
            }`}
          >
            {heatmapEntry && heatmapEntry.rank <= 5
              ? `#${heatmapEntry.rank} ${data?.label} (${(heatmapEntry.suspicion_score * 100).toFixed(1)}%)`
              : isFaulted
              ? `FAULT${data?.faultAlpha !== undefined ? ` @${Math.round(data.faultAlpha * 100)}%` : ''}`
              : isEstimated
              ? `EST${data?.estAlpha !== undefined ? ` @${Math.round(data.estAlpha * 100)}%` : ''}`
              : isOpen
              ? 'OPEN'
              : data?.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { busNode: BusNode };
const edgeTypes = { branchEdge: BranchEdge };

export function NetworkDiagram({
  topology,
  loadFlowResult,
  faultedBranchId,
  faultAlpha,
  estimatedBranchId,
  estimatedAlpha,
  sensorBuses = [],
  openBranches = [],
  restoredBuses = [],
  selectedBusId,
  selectedBranchId,
  onSelectBus,
  onSelectBranch,
  onSelectSensor,
  branchVisualStates = null,
  branchHeatmap = null,
  dimmedBusIds = null,
  dimmedBranchIds = null,
  criticalCategories = null,
  affectedLoadBuses = null,
  digitalTwinMode = false,
  heightClass = 'h-[470px]',
}) {
  const { isDark } = useTheme();
  const busMetricsMap = useMemo(() => {
    const map = {};
    const list = loadFlowResult?.buses || [];
    for (const b of list) {
      map[b.bus_id] = b;
    }
    return map;
  }, [loadFlowResult]);

  const branchMetricsMap = useMemo(() => {
    const map = {};
    const list = loadFlowResult?.branches || [];
    for (const br of list) {
      map[br.branch_id] = br;
    }
    return map;
  }, [loadFlowResult]);

  const faultedBranchObj = useMemo(
    () => (topology?.branches || []).find((b) => b.branch_id === faultedBranchId),
    [topology, faultedBranchId]
  );

  const nodes = useMemo(() => {
    if (!topology?.buses) return [];
    const sensorSet = new Set(sensorBuses.map((s) => String(s)));
    const restoredSet = new Set(restoredBuses.map((s) => String(s)));

    return topology.buses.map((bus) => {
      const m = busMetricsMap[bus.bus_id];
      const isFaultAdj =
        faultedBranchObj &&
        (faultedBranchObj.from_bus === bus.bus_id || faultedBranchObj.to_bus === bus.bus_id);

      return {
        id: bus.bus_id,
        type: 'busNode',
        position: { x: bus.x ?? 0, y: bus.y ?? 0 },
        selected: selectedBusId === bus.bus_id,
        data: {
          busId: bus.bus_id,
          isSource: bus.is_source,
          vAvgPu: m?.v_avg_pu ?? null,
          vMinPu: m?.v_min_pu ?? null,
          energized: m?.energized,
          violation: m?.violation,
          hasSensor: sensorSet.has(bus.bus_id),
          isFaultAdjacent: Boolean(isFaultAdj),
          isRestored: restoredSet.has(bus.bus_id),
          isDimmed: dimmedBusIds ? dimmedBusIds.has(bus.bus_id) : false,
          loadKw: m?.load_kw ?? 0,
          criticalCategory: criticalCategories ? criticalCategories[bus.bus_id] : null,
          isAffectedLoad: affectedLoadBuses ? affectedLoadBuses.has(bus.bus_id) : false,
          digitalTwinMode,
          onSelectSensor,
        },
      };
    });
  }, [
    topology,
    busMetricsMap,
    sensorBuses,
    restoredBuses,
    selectedBusId,
    faultedBranchObj,
    dimmedBusIds,
    criticalCategories,
    affectedLoadBuses,
    digitalTwinMode,
    onSelectSensor,
  ]);

  const edges = useMemo(() => {
    if (!topology?.branches) return [];
    const openSet = new Set(openBranches);

    return topology.branches.map((br) => {
      const m = branchMetricsMap[br.branch_id];
      const isOpen = m ? m.is_open : openSet.has(br.branch_id) || Boolean(br.normally_open);
      const flowDir = m?.power_flow_direction || 'from_to';
      const reverseArrow = flowDir === 'to_from' && !isOpen;

      const source = reverseArrow ? br.to_bus : br.from_bus;
      const target = reverseArrow ? br.from_bus : br.to_bus;

      const isFaulted = faultedBranchId === br.branch_id;
      const isEstimated = estimatedBranchId === br.branch_id && !isFaulted;
      const isOverloaded = (m?.loading_pct || 0) > 85;
      const isTieClosed = Boolean(br.normally_open) && !isOpen;
      const twinVisualState = branchVisualStates ? branchVisualStates[br.branch_id] : null;
      const heatmapEntry = branchHeatmap ? branchHeatmap[br.branch_id] : null;

      let arrowColor = isDark ? '#38bdf8' : '#0284c7';
      if (heatmapEntry) arrowColor = heatmapEntry.stroke || '#10b981';
      else if (twinVisualState === 'FAULT') arrowColor = '#ef4444';
      else if (twinVisualState === 'HIGH_RISK') arrowColor = '#f97316';
      else if (twinVisualState === 'WARNING') arrowColor = '#eab308';
      else if (twinVisualState === 'NORMAL') arrowColor = '#10b981';
      else if (isFaulted) arrowColor = '#ef4444';
      else if (isEstimated) arrowColor = '#f59e0b';
      else if (isOverloaded) arrowColor = '#f59e0b';
      else if (isTieClosed) arrowColor = isDark ? '#22d3ee' : '#0891b2';

      return {
        id: br.branch_id,
        source,
        target,
        type: 'branchEdge',
        selected: selectedBranchId === br.branch_id,
        markerEnd: isOpen
          ? undefined
          : {
              type: MarkerType.ArrowClosed,
              width: 14,
              height: 14,
              color: arrowColor,
            },
        data: {
          branch: br,
          metrics: m,
          label: br.branch_id,
          isFaulted,
          faultAlpha: isFaulted ? faultAlpha : undefined,
          isEstimated,
          estAlpha: isEstimated ? estimatedAlpha : undefined,
          isOpen,
          isOverloaded,
          isTieClosed,
          isIsolated: openSet.has(br.branch_id),
          showLabel: Boolean(br.normally_open),
          twinVisualState,
          heatmapEntry,
          isDimmed: dimmedBranchIds ? dimmedBranchIds.has(br.branch_id) : false,
        },
      };
    });
  }, [
    topology,
    branchMetricsMap,
    openBranches,
    faultedBranchId,
    faultAlpha,
    estimatedBranchId,
    estimatedAlpha,
    selectedBranchId,
    branchVisualStates,
    branchHeatmap,
    dimmedBranchIds,
    isDark,
  ]);

  const selectedBusData = selectedBusId ? busMetricsMap[selectedBusId] : null;
  const selectedBusMeta = (topology?.buses || []).find((b) => b.bus_id === selectedBusId);

  const selectedBranchData = selectedBranchId ? branchMetricsMap[selectedBranchId] : null;
  const selectedBranchMeta = (topology?.branches || []).find(
    (b) => b.branch_id === selectedBranchId
  );

  return (
    <div className="space-y-3">
      {/* Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1a2c48] bg-[#091220] px-3 py-2 text-[11px] text-slate-300">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Normal (0.95–1.05 pu)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Voltage/Load Warning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Fault / Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-cyan-600 text-[8px] font-bold text-white">
              S
            </span>
            Sensor Installed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
            Open Tie / Switch
          </span>
        </div>
        <span className="text-[10px] uppercase tracking-wider text-slate-400">
          Click any Bus or Branch to inspect telemetry
        </span>
      </div>

      {/* Diagram Canvas + Inspector */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-4">
        <div
          className={`scada-subpanel overflow-hidden xl:col-span-3 ${heightClass}`}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.22 }}
            minZoom={0.25}
            maxZoom={2.2}
            onNodeClick={(_, node) => {
              onSelectBus?.(node.id);
            }}
            onEdgeClick={(_, edge) => {
              onSelectBranch?.(edge.id);
            }}
          >
            <Background color={isDark ? '#172842' : '#cbd5e1'} gap={20} size={1} />
            <Controls />
            <MiniMap
              className="!h-20 !w-32 opacity-85"
              nodeColor={(n) => {
                if (n.data?.isFaultAdjacent || n.data?.violation === 'UNDERVOLTAGE_CRIT')
                  return '#ef4444';
                if (n.data?.violation === 'UNDERVOLTAGE_WARN' || n.data?.violation === 'OVERVOLTAGE')
                  return '#f59e0b';
                if (n.data?.hasSensor) return '#06b6d4';
                return '#10b981';
              }}
              maskColor={isDark ? 'rgba(6, 11, 20, 0.72)' : 'rgba(226, 232, 240, 0.72)'}
            />
          </ReactFlow>
        </div>

        {/* Selection Inspector Panel */}
        <div className="scada-subpanel flex flex-col justify-between p-3.5 text-xs">
          <div>
            <div className="flex items-center gap-2 border-b border-[#192b45] pb-2 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              <Activity className="h-3.5 w-3.5" />
              <span>Telemetry Inspector</span>
            </div>

            {selectedBusMeta ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Selected Bus</span>
                  <span className="font-mono-num rounded bg-blue-500/15 px-2 py-0.5 font-bold text-cyan-300">
                    {selectedBusMeta.bus_id}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Nominal Base</span>
                  <span className="font-mono-num text-slate-200">
                    {selectedBusData
                      ? `${selectedBusData.base_kv_ll.toFixed(2)} kV L-L / ${selectedBusData.base_kv_ln.toFixed(3)} kV L-N`
                      : `${selectedBusMeta.base_kv_ll || '-'} kV L-L`}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Sensor Equipped</span>
                  <span className="font-mono-num text-slate-200">
                    {sensorBuses.includes(selectedBusMeta.bus_id) ? 'YES (Active)' : 'NO'}
                  </span>
                </div>

                {selectedBusData ? (
                  <>
                    <div className="rounded border border-[#1a2c46] bg-[#0b1525] p-2.5">
                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Phase-to-Neutral Voltages
                      </div>
                      {['A', 'B', 'C'].map((ph) => {
                        const vpu = selectedBusData.v_pu_phases?.[ph];
                        const vkv = selectedBusData.v_kv_ln_phases?.[ph];
                        const ang = selectedBusData.v_angle_deg_phases?.[ph];
                        if (vpu === null || vpu === undefined) return null;
                        return (
                          <div
                            key={ph}
                            className="font-mono-num flex items-center justify-between py-0.5 text-[11px]"
                          >
                            <span className="text-slate-400">Phase {ph}</span>
                            <span className="text-slate-100">
                              {vpu.toFixed(4)} pu ({vkv.toFixed(3)} kV ∠ {ang.toFixed(1)}°)
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="rounded border border-[#1a2c46] bg-[#0b1525] p-2.5">
                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Line-to-Line Voltages
                      </div>
                      {['AB', 'BC', 'CA'].map((pair) => {
                        const vll = selectedBusData.v_ll_kv?.[pair];
                        const vllPu = selectedBusData.v_ll_pu?.[pair];
                        if (vll === null || vll === undefined) return null;
                        return (
                          <div
                            key={pair}
                            className="font-mono-num flex items-center justify-between py-0.5 text-[11px]"
                          >
                            <span className="text-slate-400">V_{pair}</span>
                            <span className="text-cyan-200">
                              {vll.toFixed(3)} kV ({vllPu.toFixed(4)} pu)
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Connected Load</span>
                      <span className="font-mono-num text-slate-200">
                        {selectedBusData.load_kw.toFixed(1)} kW / {selectedBusData.load_kvar.toFixed(1)} kvar
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Voltage Status</span>
                      <span
                        className={`font-mono-num font-semibold ${
                          selectedBusData.violation === 'NONE'
                            ? 'text-emerald-400'
                            : selectedBusData.violation === 'UNDERVOLTAGE_CRIT'
                            ? 'text-red-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {selectedBusData.violation}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5 text-[11px] text-slate-400">
                    Run Load Flow to view solved phase voltages and angles for bus{' '}
                    <span className="font-mono-num text-slate-200">{selectedBusMeta.bus_id}</span>.
                  </div>
                )}
              </div>
            ) : selectedBranchMeta ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Selected Branch</span>
                  <span className="font-mono-num rounded bg-blue-500/15 px-2 py-0.5 font-bold text-cyan-300">
                    {selectedBranchMeta.branch_id}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Path</span>
                  <span className="font-mono-num text-slate-200">
                    {selectedBranchMeta.from_bus} → {selectedBranchMeta.to_bus}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Type / Length</span>
                  <span className="font-mono-num text-slate-200">
                    {selectedBranchMeta.kind} · {(selectedBranchMeta.length_km || 0).toFixed(3)} km
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Phases</span>
                  <span className="font-mono-num text-slate-200">
                    {(selectedBranchMeta.phases || []).join(', ')}
                  </span>
                </div>

                {selectedBranchData ? (
                  <>
                    <div className="rounded border border-[#1a2c46] bg-[#0b1525] p-2.5">
                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Branch Phase Currents (RMS)
                      </div>
                      {['A', 'B', 'C'].map((ph) => {
                        const amps = selectedBranchData.i_amps_phases?.[ph];
                        if (amps === null || amps === undefined) return null;
                        return (
                          <div
                            key={ph}
                            className="font-mono-num flex items-center justify-between py-0.5 text-[11px]"
                          >
                            <span className="text-slate-400">I_{ph}</span>
                            <span className="text-slate-100">{amps.toFixed(2)} A</span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Power Flow</span>
                      <span className="font-mono-num text-cyan-300">
                        {selectedBranchData.p_kw.toFixed(1)} kW / {selectedBranchData.q_kvar.toFixed(1)} kvar
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Flow Direction</span>
                      <span className="font-mono-num text-slate-200">
                        {selectedBranchData.power_flow_direction === 'to_from'
                          ? `${selectedBranchMeta.to_bus} → ${selectedBranchMeta.from_bus}`
                          : selectedBranchData.is_open
                          ? 'OPEN (No Flow)'
                          : `${selectedBranchMeta.from_bus} → ${selectedBranchMeta.to_bus}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Branch Losses</span>
                      <span className="font-mono-num text-amber-300">
                        {selectedBranchData.loss_kw.toFixed(2)} kW / {selectedBranchData.loss_kvar.toFixed(2)} kvar
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Thermal Loading</span>
                      <span className="font-mono-num text-slate-100">
                        {selectedBranchData.loading_pct.toFixed(1)}% (of {selectedBranchData.norm_amps} A)
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5 text-[11px] text-slate-400">
                    Run Load Flow to compute current magnitudes, active/reactive flow, and thermal loading for{' '}
                    <span className="font-mono-num text-slate-200">{selectedBranchMeta.branch_id}</span>.
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-6 flex flex-col items-center justify-center text-center text-slate-500">
                <Radio className="mb-2 h-6 w-6 text-slate-600" />
                <p>Select any bus node or branch line in the single-line diagram to inspect electrical telemetry.</p>
              </div>
            )}
          </div>

          {faultedBranchId && (
            <div className="mt-3 flex items-start gap-2 rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <div>
                <div className="font-semibold">Fault Highlighted: {faultedBranchId}</div>
                {estimatedBranchId && (
                  <div className="text-red-300/90">
                    Localized: {estimatedBranchId}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
