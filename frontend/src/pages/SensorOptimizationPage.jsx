import React, { useMemo, useState } from 'react';
import { Check, DollarSign, Radar, Sparkles } from 'lucide-react';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { MetricCard } from '../components/MetricCard';
import { GenericComparisonBarChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function SensorOptimizationPage({
  topology,
  loadFlowResult,
  sensorResult,
  activeSensors,
  loading,
  onOptimizeSensors,
  onApplySensors,
}) {
  const candidatePool = useMemo(
    () => (topology?.buses || []).filter((b) => !b.is_source).map((b) => b.bus_id),
    [topology]
  );

  const [numSensorsInput, setNumSensorsInput] = useState(4);
  const [candidateSelectionByNet, setCandidateSelectionByNet] = useState({});
  const [costPerSensor, setCostPerSensor] = useState(3500);

  const netKey = topology?.id || 'default';
  const selectedCandidates = candidateSelectionByNet[netKey] ?? candidatePool;
  const maxSensors = Math.max(1, Math.min(12, candidatePool.length));
  const numSensors = Math.min(Math.max(1, numSensorsInput), maxSensors);

  const toggleCandidate = (busId) => {
    const current = candidateSelectionByNet[netKey] ?? candidatePool;
    const next = current.includes(busId)
      ? current.filter((id) => id !== busId)
      : [...current, busId];
    setCandidateSelectionByNet((prev) => ({ ...prev, [netKey]: next }));
  };

  const setCandidatesForNet = (next) => {
    setCandidateSelectionByNet((prev) => ({ ...prev, [netKey]: next }));
  };

  const handleRun = (e) => {
    e.preventDefault();
    onOptimizeSensors({
      num_sensors: numSensors,
      candidate_buses: selectedCandidates,
      cost_per_sensor: costPerSensor > 0 ? costPerSensor : null,
    });
  };

  const comparisonData = sensorResult
    ? [
        {
          strategy: 'Optimized (Greedy+1-Swap)',
          coverage: Number(sensorResult.optimized.coverage_pct.toFixed(1)),
          accuracy: Number(sensorResult.optimized.localization_accuracy_pct.toFixed(1)),
        },
        {
          strategy: 'Simple Uniform Baseline',
          coverage: Number(sensorResult.baseline_uniform.coverage_pct.toFixed(1)),
          accuracy: Number(sensorResult.baseline_uniform.localization_accuracy_pct.toFixed(1)),
        },
        {
          strategy: 'Random Placement (Mean)',
          coverage: Number(sensorResult.random_mean.coverage_pct.toFixed(1)),
          accuracy: Number(sensorResult.random_mean.localization_accuracy_pct.toFixed(1)),
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Optimal Sensor Placement"
        summary="Finds the smartest bus locations when you only have a limited number of smart sensors."
        steps={[
          'Use the slider to choose how many sensors you can afford (e.g. 4 or 5), optionally set cost per sensor, and click OPTIMIZE SENSOR PLACEMENT.',
          'Compare Optimized vs Simple Uniform Baseline vs Random placement in the bar chart.',
          'Click Apply Recommended Sensors to Fault Lab to test fault localization using your new sensor positions.',
        ]}
      />
      <form onSubmit={handleRun} className="scada-panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#192b45] pb-2.5">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Optimal Sensor Placement Configuration
            </h2>
            <p className="text-[11px] text-slate-400">
              Maximizes fault observability coverage and pairwise branch signature separability using Greedy Submodular + 1-Swap Local Search.
            </p>
          </div>
          <button
            type="submit"
            disabled={loading || selectedCandidates.length < numSensors}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <Radar className="h-4 w-4" />
            <span>{loading ? 'Optimizing...' : 'OPTIMIZE SENSOR PLACEMENT'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Number of Available Sensors ({numSensors})
            </label>
            <input
              type="range"
              min="1"
              max={Math.max(1, Math.min(12, candidatePool.length))}
              value={numSensors}
              onChange={(e) => setNumSensorsInput(parseInt(e.target.value, 10))}
              className="mt-2.5 w-full accent-cyan-400"
            />
            <div className="mt-1 flex justify-between font-mono-num text-[10px] text-slate-500">
              <span>1 sensor</span>
              <span>{Math.min(12, candidatePool.length)} sensors</span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Optional Cost per μPMU Sensor (USD)
            </label>
            <input
              type="number"
              min="0"
              step="250"
              value={costPerSensor}
              onChange={(e) => setCostPerSensor(parseFloat(e.target.value) || 0)}
              className="font-mono-num mt-1.5 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-col justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Candidate Buses ({selectedCandidates.length} selected · {activeSensors.length} active)
            </span>
            <div className="mt-1.5 flex gap-2">
              <button
                type="button"
                onClick={() => setCandidatesForNet(candidatePool)}
                className="rounded border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setCandidatesForNet([])}
                className="rounded border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-red-400"
              >
                Clear
              </button>
            </div>
          </div>
        </div>

        {/* Candidate Buses Grid */}
        <div className="flex flex-wrap gap-1.5 rounded-md border border-[#192b45] bg-[#08101d] p-3">
          {candidatePool.map((busId) => {
            const checked = selectedCandidates.includes(busId);
            return (
              <button
                key={busId}
                type="button"
                onClick={() => toggleCandidate(busId)}
                className={`font-mono-num rounded px-2 py-1 text-[11px] font-medium transition ${
                  checked
                    ? 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    : 'border border-slate-800 bg-slate-900/70 text-slate-500 hover:text-slate-300'
                }`}
              >
                Bus {busId}
              </button>
            );
          })}
        </div>
      </form>

      {sensorResult ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Sensors Deployed"
              value={sensorResult.num_sensors}
              subtitle={`Out of ${selectedCandidates.length} candidate buses`}
              icon={Radar}
              tone="cyan"
            />
            <MetricCard
              label="Fault Observability"
              value={`${sensorResult.optimized.coverage_pct.toFixed(1)}%`}
              subtitle={`Separability score: ${sensorResult.optimized.separability_pct.toFixed(1)}%`}
              icon={Sparkles}
              tone="green"
            />
            <MetricCard
              label="Localization Accuracy"
              value={`${sensorResult.optimized.localization_accuracy_pct.toFixed(1)}%`}
              subtitle={`vs Random ${sensorResult.random_mean.localization_accuracy_pct.toFixed(1)}% | Baseline ${sensorResult.baseline_uniform.localization_accuracy_pct.toFixed(1)}%`}
              tone="blue"
            />
            <MetricCard
              label="Est. Deployment Cost"
              value={
                sensorResult.estimated_total_cost !== null &&
                sensorResult.estimated_total_cost !== undefined
                  ? `$${sensorResult.estimated_total_cost.toLocaleString()}`
                  : 'N/A'
              }
              subtitle={
                sensorResult.cost_per_sensor
                  ? `$${sensorResult.cost_per_sensor.toLocaleString()} / sensor`
                  : 'User cost not specified'
              }
              icon={DollarSign}
              tone="amber"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="scada-panel p-4 lg:col-span-2">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Recommended Sensor Placement Map
                </h3>
                <button
                  type="button"
                  onClick={() => onApplySensors(sensorResult.recommended_buses)}
                  className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Apply Recommended Sensors to Fault Lab</span>
                </button>
              </div>
              <NetworkDiagram
                topology={topology}
                loadFlowResult={loadFlowResult}
                sensorBuses={sensorResult.recommended_buses}
                heightClass="h-[400px]"
              />
            </div>

            <div className="scada-panel flex flex-col justify-between p-4 text-xs">
              <div className="space-y-4">
                <div>
                  <h3 className="mb-2 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Recommended Sensor Buses
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {sensorResult.recommended_buses.map((b) => (
                      <span
                        key={b}
                        className="font-mono-num rounded border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 font-semibold text-cyan-200"
                      >
                        Bus {b}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                    Strategy Comparison (OpenDSS Fault Suite)
                  </h4>
                  <GenericComparisonBarChart
                    data={comparisonData}
                    xKey="strategy"
                    bars={[
                      { key: 'coverage', name: 'Observability %', color: '#22d3ee' },
                      { key: 'accuracy', name: 'Localization Acc %', color: '#3b82f6' },
                    ]}
                    yUnit="%"
                    height={210}
                  />
                </div>
              </div>

              <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                <strong>Optimality Note:</strong> {sensorResult.optimality_note}
              </div>
            </div>
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Sensor Optimization Not Run"
          description="Choose the number of available sensors and candidate buses above, then click OPTIMIZE SENSOR PLACEMENT to compute coverage, separability, and localization benchmarks."
        />
      )}
    </div>
  );
}
