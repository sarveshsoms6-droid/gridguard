import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { GenericMetricLineChart } from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function RobustnessPage({
  activeSensors,
  robustnessResult,
  loading,
  onRunRobustness,
}) {
  const [maxNoisePct, setMaxNoisePct] = useState(10);
  const [loadMinPct, setLoadMinPct] = useState(50);
  const [loadMaxPct, setLoadMaxPct] = useState(150);
  const [maxMissingPct, setMaxMissingPct] = useState(50);
  const [trialsPerPoint, setTrialsPerPoint] = useState(6);

  const handleSubmit = (e) => {
    e.preventDefault();
    onRunRobustness({
      max_noise_pct: maxNoisePct,
      load_min_pct: loadMinPct,
      load_max_pct: loadMaxPct,
      max_missing_pct: maxMissingPct,
      trials_per_point: trialsPerPoint,
    });
  };

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Robustness & Uncertainty Testing"
        summary="Stress-tests fault detection and localization against sensor noise, load swings, fault resistance, and dropped sensor packets."
        steps={[
          'Adjust the noise (0–10%), load variation (50–150%), and missing sensor percentage bounds, then click Run Robustness Suite.',
          'Review the 4 stress charts to see how accuracy and error behave under imperfect real-world telemetry.',
        ]}
      />
      <form onSubmit={handleSubmit} className="scada-panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#192b45] pb-2.5">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Robustness &amp; Monte Carlo Uncertainty Analysis
            </h2>
            <p className="text-[11px] text-slate-400">
              Executes multi-scenario OpenDSS sweeps across measurement noise, load variation, fault impedance, and missing sensor packets.
            </p>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <ShieldAlert className="h-4 w-4" />
            <span>{loading ? 'Running Sweeps...' : 'Run Robustness Suite'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Max Measurement Noise (0–10%)
            </label>
            <input
              type="number"
              min="1"
              max="10"
              step="1"
              value={maxNoisePct}
              onChange={(e) => setMaxNoisePct(parseFloat(e.target.value) || 10)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Min Load Variation (%)
            </label>
            <input
              type="number"
              min="50"
              max="100"
              step="10"
              value={loadMinPct}
              onChange={(e) => setLoadMinPct(parseFloat(e.target.value) || 50)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Max Load Variation (%)
            </label>
            <input
              type="number"
              min="100"
              max="150"
              step="10"
              value={loadMaxPct}
              onChange={(e) => setLoadMaxPct(parseFloat(e.target.value) || 150)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Max Missing Sensors (0–50%)
            </label>
            <input
              type="number"
              min="0"
              max="50"
              step="5"
              value={maxMissingPct}
              onChange={(e) => setMaxMissingPct(parseFloat(e.target.value) || 50)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Trials per Sweep Point
            </label>
            <input
              type="number"
              min="3"
              max="20"
              step="1"
              value={trialsPerPoint}
              onChange={(e) => setTrialsPerPoint(parseInt(e.target.value, 10) || 6)}
              className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100"
            />
          </div>
        </div>

        <div className="rounded border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-200">
          <strong>Simulation Provenance Notice:</strong> All robustness scenarios are generated via synthetic OpenDSS power-system simulation with controlled Gaussian sensor noise and dropout perturbations ({activeSensors.length} monitored sensor buses) — not live field PMU recordings.
        </div>
      </form>

      {robustnessResult ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <MetricCard
              label="Uncertainty Indicator"
              value={robustnessResult.uncertainty_indicator}
              subtitle={`Mean Error: ${robustnessResult.summary.mean_error_km.toFixed(4)} km`}
              tone={
                robustnessResult.uncertainty_indicator === 'LOW'
                  ? 'green'
                  : robustnessResult.uncertainty_indicator === 'MODERATE'
                  ? 'amber'
                  : 'red'
              }
            />
            <MetricCard
              label="Detection Precision / Recall"
              value={`${(robustnessResult.summary.precision * 100).toFixed(1)}%`}
              subtitle={`Recall: ${(robustnessResult.summary.recall * 100).toFixed(1)}% | F1: ${(robustnessResult.summary.f1_score * 100).toFixed(1)}%`}
              tone="cyan"
            />
            <MetricCard
              label="Failed Localization Cases"
              value={robustnessResult.summary.failed_cases}
              subtitle={`Out of ${robustnessResult.summary.total_scenarios} scenarios`}
              tone={robustnessResult.summary.failed_cases > 0 ? 'amber' : 'green'}
            />
            <MetricCard
              label="Performance Degradation"
              value={`${robustnessResult.summary.performance_degradation_pct.toFixed(1)}%`}
              subtitle="Accuracy drop from 0% noise to max stress"
              tone="amber"
            />
            <MetricCard
              label="Data Provenance"
              value="SIMULATED"
              subtitle={`OpenDSS Monte Carlo (${robustnessResult.execution_time_ms.toFixed(0)} ms)`}
              tone="blue"
            />
          </div>

          {/* 4 Required Robustness Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                1. Measurement Noise vs Localization Accuracy
              </h3>
              <GenericMetricLineChart
                data={robustnessResult.noise_sweep}
                xKey="noise_pct"
                xLabel="Gaussian Noise (%)"
                yUnit="%"
                series={[
                  { key: 'accuracy_pct', name: 'Branch Accuracy (%)', color: '#22d3ee' },
                  { key: 'f1_pct', name: 'Detection F1 (%)', color: '#10b981' },
                ]}
              />
            </div>

            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                2. Load Variation vs Localization Accuracy
              </h3>
              <GenericMetricLineChart
                data={robustnessResult.load_sweep}
                xKey="load_pct"
                xLabel="Feeder Loading (%)"
                yUnit="%"
                series={[
                  { key: 'accuracy_pct', name: 'Branch Accuracy (%)', color: '#3b82f6' },
                ]}
              />
            </div>

            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                3. Fault Impedance vs Detection Performance
              </h3>
              <GenericMetricLineChart
                data={robustnessResult.impedance_sweep}
                xKey="resistance_ohm"
                xLabel="Fault Resistance R_f (Ω)"
                yUnit="%"
                series={[
                  { key: 'precision_pct', name: 'Precision (%)', color: '#22d3ee' },
                  { key: 'recall_pct', name: 'Recall (%)', color: '#f59e0b' },
                  { key: 'f1_pct', name: 'F1-Score (%)', color: '#10b981' },
                ]}
              />
            </div>

            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                4. Missing Measurements vs Localization Error
              </h3>
              <GenericMetricLineChart
                data={robustnessResult.missing_sweep}
                xKey="missing_pct"
                xLabel="Missing Sensor Measurements (%)"
                yUnit=" km"
                series={[
                  { key: 'mean_error_km', name: 'Mean Localization Error (km)', color: '#ef4444' },
                ]}
              />
            </div>
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Robustness Suite Not Executed"
          description="Configure uncertainty bounds above and click RUN ROBUSTNESS SUITE to evaluate localization stability under noise, load swings, fault resistance, and missing telemetry."
        />
      )}
    </div>
  );
}
