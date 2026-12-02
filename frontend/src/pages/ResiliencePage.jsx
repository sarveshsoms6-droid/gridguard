import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Play, ShieldCheck } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import {
  GenericComparisonBarChart,
  GenericMetricLineChart,
} from '../charts/EngineeringCharts';
import { EmptyEngineState } from '../components/EmptyEngineState';
import { QuickGuideBanner } from '../components/QuickGuideBanner';
import { useTheme } from '../context/themeContext';
import { gridApi } from '../services/api';

function CircularResilienceGauge({ score, isProvisional, availableWeightPct }) {
  const { isDark } = useTheme();
  const numericScore = score !== null && score !== undefined ? score : 0;
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, numericScore)) / 100) * circumference;

  let strokeColor = '#10b981';
  if (score === null || score === undefined) strokeColor = isDark ? '#475569' : '#94a3b8';
  else if (numericScore < 55) strokeColor = '#ef4444';
  else if (numericScore < 75) strokeColor = '#f59e0b';
  else if (numericScore < 90) strokeColor = isDark ? '#22d3ee' : '#0891b2';

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <div className="relative h-44 w-44">
        <svg className="h-full w-full -rotate-90" viewBox="0 0 160 160">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke={isDark ? '#162742' : '#cbd5e1'}
            strokeWidth="12"
          />
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={score !== null && score !== undefined ? offset : circumference}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono-num text-3xl font-bold text-slate-100">
            {score !== null && score !== undefined ? score.toFixed(1) : '—'}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            / 100 Resilience
          </span>
          <span
            className={`mt-1 rounded px-2 py-0.5 text-[9px] font-bold uppercase ${
              isProvisional
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-emerald-500/20 text-emerald-300'
            }`}
          >
            {isProvisional ? `Provisional (${availableWeightPct}%)` : 'Full Score (100%)'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function ResiliencePage({
  selectedNetworkId,
  resilienceResult,
  loading,
  onCalculateResilience,
}) {
  const [historyRows, setHistoryRows] = useState([]);

  useEffect(() => {
    let active = true;
    async function loadHist() {
      try {
        const res = await gridApi.getResilienceHistory(selectedNetworkId);
        if (active) {
          const rows = (res.history || [])
            .slice()
            .reverse()
            .map((h, i) => ({
              eval_idx: i + 1,
              overall_score: h.overall_score ?? 0,
              F: h.F ?? null,
              S: h.S ?? null,
              C: h.C ?? null,
              U: h.U ?? null,
              T: h.T ?? null,
            }));
          setHistoryRows(rows);
        }
      } catch {
        // ignore
      }
    }
    loadHist();
    return () => {
      active = false;
    };
  }, [selectedNetworkId, resilienceResult]);

  const comps = resilienceResult?.components || [];
  const getComp = (key) => comps.find((c) => c.key === key);

  const componentChartData = comps.map((c) => ({
    metric: `${c.symbol} (${c.weight_pct}%)`,
    score: c.score !== null && c.score !== undefined ? Number(c.score.toFixed(1)) : 0,
  }));

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Grid Resilience Score (0–100)"
        summary="Combines localization, sensors, critical load restoration, robustness, and response speed into one overall health grade."
        steps={[
          'Click Score From Session Data to compute a provisional score from only the modules you have run so far.',
          'Or click Compute Complete Resilience Suite to run every OpenDSS benchmark automatically for the full 100%-weight score.',
        ]}
      />
      {/* Header Controls */}
      <div className="scada-panel flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-2.5">
          <div className="rounded-md bg-emerald-500/15 p-2 text-emerald-400">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
              Grid Resilience Score — R = 0.25F + 0.20S + 0.25C + 0.20U + 0.10T
            </h2>
            <p className="text-[11px] text-slate-400">
              Computed strictly from OpenDSS simulation, localization benchmarks, sensor optimization, uncertainty sweeps, and FLISR recovery.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => onCalculateResilience({ run_full_suite: false })}
            className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Score From Session Data</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => onCalculateResilience({ run_full_suite: true })}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-blue-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            <span>{loading ? 'Evaluating Suite...' : 'Compute Complete Resilience Suite'}</span>
          </button>
        </div>
      </div>

      {resilienceResult ? (
        <>
          {resilienceResult.is_provisional && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <strong>Provisional Resilience Score ({resilienceResult.available_weight_pct}% of weights available):</strong>{' '}
                Unevaluated modules are marked <code>UNAVAILABLE</code> and excluded by renormalizing remaining weights. Click <strong>Compute Complete Resilience Suite</strong> to run all OpenDSS evaluations for a 100%-weight score.
              </div>
            </div>
          )}

          {/* Component Score Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <MetricCard
              label="Overall Score (R)"
              value={
                resilienceResult.overall_score !== null
                  ? resilienceResult.overall_score.toFixed(1)
                  : 'N/A'
              }
              unit="/ 100"
              subtitle={
                resilienceResult.is_provisional
                  ? `Provisional (${resilienceResult.available_weight_pct}% wt)`
                  : 'Full 100% Weight'
              }
              tone={
                (resilienceResult.overall_score || 0) >= 80
                  ? 'green'
                  : (resilienceResult.overall_score || 0) >= 60
                  ? 'amber'
                  : 'red'
              }
            />
            {['localization', 'sensor_coverage', 'critical_restoration', 'robustness', 'recovery_time'].map(
              (key) => {
                const c = getComp(key);
                return (
                  <MetricCard
                    key={key}
                    label={`${c?.symbol}: ${c?.label} (${c?.weight_pct}%)`}
                    value={c?.available ? c.score.toFixed(1) : 'UNAVAIL'}
                    unit={c?.available ? '/ 100' : ''}
                    subtitle={c?.source}
                    tone={!c?.available ? 'amber' : c.score >= 80 ? 'green' : c.score >= 60 ? 'cyan' : 'red'}
                  />
                );
              }
            )}
          </div>

          {/* Gauge + Component Bar Chart + Weakest Category */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="scada-panel flex flex-col items-center justify-between p-4">
              <h3 className="w-full border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Resilience Index Gauge
              </h3>
              <CircularResilienceGauge
                score={resilienceResult.overall_score}
                isProvisional={resilienceResult.is_provisional}
                availableWeightPct={resilienceResult.available_weight_pct}
              />
              <div className="w-full rounded border border-[#1a2c48] bg-[#0a1322] p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Weakest Category</span>
                  <span className="font-semibold text-amber-300">
                    {resilienceResult.weakest_category}
                  </span>
                </div>
                {resilienceResult.weakest_score !== null && (
                  <div className="mt-1 flex items-center justify-between font-mono-num">
                    <span className="text-slate-400">Weakest Score</span>
                    <span className="text-amber-300">
                      {resilienceResult.weakest_score.toFixed(1)} / 100
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="scada-panel p-4 lg:col-span-2">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Component Score Breakdown (0 – 100 Normalized)
              </h3>
              <GenericComparisonBarChart
                data={componentChartData}
                xKey="metric"
                bars={[{ key: 'score', name: 'Component Score', color: '#22d3ee' }]}
                height={260}
              />
            </div>
          </div>

          {/* Before/After Comparison + Historical Trend + Recommendations */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Before vs After Resilience Progression
              </h3>
              {resilienceResult.comparison_stages?.length > 0 ? (
                <GenericComparisonBarChart
                  data={resilienceResult.comparison_stages}
                  xKey="stage"
                  bars={[{ key: 'score', name: 'Resilience Score', color: '#10b981' }]}
                  height={230}
                />
              ) : (
                <div className="py-10 text-center text-xs text-slate-500">
                  Run Sensor Optimization &amp; Performance Benchmark (or Complete Suite) to view Before/After comparison.
                </div>
              )}
            </div>

            <div className="scada-panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
                Historical Resilience Evaluations Trend
              </h3>
              {historyRows.length > 0 ? (
                <GenericMetricLineChart
                  data={historyRows}
                  xKey="eval_idx"
                  xLabel="Evaluation Run #"
                  series={[
                    { key: 'overall_score', name: 'Overall Resilience R', color: '#10b981' },
                  ]}
                  height={230}
                />
              ) : (
                <div className="py-10 text-center text-xs text-slate-500">
                  Evaluation history will chart here across multiple runs.
                </div>
              )}
            </div>
          </div>

          <div className="scada-panel p-4 text-xs">
            <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
              {resilienceResult.overall_score >= 80 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              )}
              <span>Engineering Recommendations to Improve Network Resilience</span>
            </h3>
            <ul className="list-disc space-y-1.5 pl-5 text-slate-200">
              {resilienceResult.recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          </div>
        </>
      ) : (
        <EmptyEngineState
          title="Grid Resilience Score Not Calculated"
          description="Click SCORE FROM SESSION DATA to compute an honest provisional score from modules already run, or click COMPUTE COMPLETE RESILIENCE SUITE to run all 5 OpenDSS evaluations end-to-end."
          actionLabel="Compute Complete Resilience Suite"
          onAction={() => onCalculateResilience({ run_full_suite: true })}
          loading={loading}
        />
      )}
    </div>
  );
}
