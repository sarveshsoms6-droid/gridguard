import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import {
  GenericComparisonBarChart,
  GenericMetricLineChart,
} from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function PerformancePage({
  performanceResult,
  activeSensors,
  loading,
  onRunPerformance,
}) {
  const [testSize, setTestSize] = useState(24);
  const [noisePct, setNoisePct] = useState(2.0);

  const handleRun = (e) => {
    e.preventDefault();
    onRunPerformance({
      test_scenarios: testSize,
      noise_pct: noisePct,
    });
  };

  const cm = performanceResult?.confusion_matrix;
  const comparisons = performanceResult?.comparisons || [];
  const primary = comparisons.find((c) => c.key === 'proposed_optimized') || comparisons[0];

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Performance Evaluation Benchmark"
        summary="Benchmarks Baseline, Proposed Z-Bus, and ML Hybrid algorithms on unseen OpenDSS fault test cases."
        steps={[
          'Choose the number of held-out test cases and noise floor %, then click Run Benchmark Evaluation.',
          'Inspect the 5×5 Confusion Matrix and comparison table to verify Precision, Recall, F1-score, and km localization error.',
        ]}
      />
      <form onSubmit={handleRun} className="scada-panel flex flex-wrap items-end justify-between gap-4 p-4">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Quantitative Performance Evaluation (Train / Test Split)
          </h2>
          <p className="text-[11px] text-slate-400">
            Evaluates Baseline, Proposed Z-Bus Residual, ML-Hybrid (trained on disjoint split), Optimized Sensors, and Random Sensors on identical held-out OpenDSS fault cases.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Test Fault Cases
            </label>
            <input
              type="number"
              min="12"
              max="60"
              step="4"
              value={testSize}
              onChange={(e) => setTestSize(parseInt(e.target.value, 10) || 24)}
              className="font-mono-num mt-1 w-24 rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Noise Floor (%)
            </label>
            <input
              type="number"
              min="0"
              max="10"
              step="0.5"
              value={noisePct}
              onChange={(e) => setNoisePct(parseFloat(e.target.value) || 0)}
              className="font-mono-num mt-1 w-24 rounded-md border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <BarChart3 className="h-4 w-4" />
            <span>{loading ? 'Evaluating...' : 'Run Benchmark Evaluation'}</span>
          </button>
        </div>
      </form>

      {performanceResult && primary ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-8">
            <MetricCard
              label="Loc. Accuracy"
              value={`${primary.localization_accuracy_pct.toFixed(1)}%`}
              subtitle={`1-Hop: ${primary.within_one_hop_pct.toFixed(1)}%`}
              tone="cyan"
            />
            <MetricCard
              label="Precision"
              value={`${(primary.precision * 100).toFixed(1)}%`}
              tone="green"
            />
            <MetricCard
              label="Recall"
              value={`${(primary.recall * 100).toFixed(1)}%`}
              tone="green"
            />
            <MetricCard
              label="F1-Score"
              value={`${(primary.f1_score * 100).toFixed(1)}%`}
              tone="blue"
            />
            <MetricCard
              label="Mean Abs Error"
              value={primary.mean_abs_error_km.toFixed(3)}
              unit="km"
              tone="amber"
            />
            <MetricCard
              label="Avg Exec Time"
              value={primary.avg_execution_time_ms.toFixed(2)}
              unit="ms"
              tone="blue"
            />
            <MetricCard
              label="Sensor Efficiency"
              value={primary.sensor_efficiency.toFixed(2)}
              subtitle={`${activeSensors.length} sensors`}
              tone="cyan"
            />
            <MetricCard
              label="Robustness Score"
              value={performanceResult.robustness_score.toFixed(1)}
              unit="/100"
              tone="green"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Algorithm &amp; Sensor Strategy Comparison
              </h3>
              <GenericComparisonBarChart
                data={comparisons}
                xKey="label"
                bars={[
                  { key: 'localization_accuracy_pct', name: 'Exact Branch Acc (%)', color: '#22d3ee' },
                  { key: 'within_one_hop_pct', name: 'Within 1-Hop (%)', color: '#3b82f6' },
                  { key: 'f1_pct', name: 'Detection F1 (%)', color: '#10b981' },
                ]}
                yUnit="%"
                height={260}
              />
            </div>

            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Error &amp; Latency Across Test Scenarios
              </h3>
              <GenericMetricLineChart
                data={performanceResult.scenario_trace || []}
                xKey="scenario_idx"
                xLabel="Held-out Test Scenario #"
                yUnit=" km"
                series={[
                  { key: 'proposed_error_km', name: 'Proposed Error (km)', color: '#22d3ee' },
                  { key: 'baseline_error_km', name: 'Baseline Error (km)', color: '#f59e0b' },
                ]}
                height={260}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Confusion Matrix */}
            {cm && (
              <div className="scada-panel p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Fault Type Classification Confusion Matrix
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-center font-mono-num text-xs">
                    <thead>
                      <tr>
                        <th className="border border-[#1d304d] bg-[#0a1322] p-2 text-[10px] text-slate-400">
                          Actual \ Pred
                        </th>
                        {cm.labels.map((lbl) => (
                          <th
                            key={lbl}
                            className="border border-[#1d304d] bg-[#0a1322] p-2 text-[10px] text-cyan-300"
                          >
                            {lbl}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {cm.matrix.map((row, rIdx) => (
                        <tr key={cm.labels[rIdx]}>
                          <td className="border border-[#1d304d] bg-[#0a1322] p-2 font-semibold text-cyan-300">
                            {cm.labels[rIdx]}
                          </td>
                          {row.map((val, cIdx) => (
                            <td
                              key={cIdx}
                              className={`border border-[#1d304d] p-2 font-semibold ${
                                rIdx === cIdx
                                  ? 'bg-emerald-500/20 text-emerald-200'
                                  : val > 0
                                  ? 'bg-red-500/15 text-red-300'
                                  : 'text-slate-500'
                              }`}
                            >
                              {val}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2.5 text-[11px] text-slate-400">
                  Train split size: {performanceResult.train_scenarios_count} scenarios · Held-out test split: {performanceResult.test_scenarios_count} scenarios (seed disjoint).
                </p>
              </div>
            )}

            {/* Comparison Table */}
            <div className="scada-panel p-4 lg:col-span-2">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Benchmark Metrics Comparison Table
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1d304d] text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Configuration</th>
                      <th className="px-3 py-2">Branch Acc</th>
                      <th className="px-3 py-2">1-Hop Acc</th>
                      <th className="px-3 py-2">MAE (km)</th>
                      <th className="px-3 py-2">Precision</th>
                      <th className="px-3 py-2">Recall</th>
                      <th className="px-3 py-2">F1</th>
                      <th className="px-3 py-2">Time (ms)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#15243b] font-mono-num">
                    {comparisons.map((row) => (
                      <tr key={row.key} className="hover:bg-[#122138]">
                        <td className="px-3 py-2 font-sans font-medium text-slate-100">
                          {row.label}
                        </td>
                        <td className="px-3 py-2 text-cyan-300">
                          {row.localization_accuracy_pct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-blue-300">
                          {row.within_one_hop_pct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-amber-300">
                          {row.mean_abs_error_km.toFixed(4)}
                        </td>
                        <td className="px-3 py-2">{(row.precision * 100).toFixed(1)}%</td>
                        <td className="px-3 py-2">{(row.recall * 100).toFixed(1)}%</td>
                        <td className="px-3 py-2 text-emerald-300">
                          {(row.f1_score * 100).toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-slate-300">
                          {row.avg_execution_time_ms.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Performance Evaluation Not Executed"
          description="Click RUN BENCHMARK EVALUATION to run held-out OpenDSS test scenarios and compute real confusion matrices, localization error, precision/recall/F1, and baseline comparisons."
        />
      )}
    </div>
  );
}
