import React, { useState } from 'react';
import { Download, FileCheck2, FileText } from 'lucide-react';
import { gridApi } from '../services/api';
import { QuickGuideBanner } from '../components/QuickGuideBanner';

export function ReportsPage({
  selectedNetworkId,
  loadFlowResult,
  faultResult,
  localizationResult,
  sensorResult,
  robustnessResult,
  performanceResult,
  recoveryResult,
  criticalLoadsResult,
  resilienceResult,
  loading,
  onGenerateReport,
  generatedReport,
}) {
  const [engineerName, setEngineerName] = useState('Power Systems Protection Team');
  const [notes, setNotes] = useState(
    'Automated OpenDSS steady-state fault simulation and impedance-signature localization verification.'
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    onGenerateReport({
      network_id: selectedNetworkId,
      engineer_name: engineerName,
      notes,
      loadflow_result: loadFlowResult,
      fault_result: faultResult,
      localization_result: localizationResult,
      sensor_result: sensorResult,
      robustness_result: robustnessResult,
      performance_result: performanceResult,
      recovery_result: recoveryResult,
      critical_loads_result: criticalLoadsResult,
      resilience_result: resilienceResult,
    });
  };

  const readiness = [
    { label: 'Load-Flow Analysis', ready: Boolean(loadFlowResult) },
    { label: 'Fault Simulation & Localization', ready: Boolean(faultResult && localizationResult) },
    { label: 'Sensor Placement Optimization', ready: Boolean(sensorResult) },
    { label: 'Critical Load Analysis', ready: Boolean(criticalLoadsResult) },
    { label: 'Robustness & Uncertainty Sweeps', ready: Boolean(robustnessResult) },
    { label: 'Performance Benchmark Metrics', ready: Boolean(performanceResult) },
    { label: 'Network Recovery Analysis', ready: Boolean(recoveryResult) },
    { label: 'Grid Resilience Score', ready: Boolean(resilienceResult) },
  ];

  return (
    <div className="space-y-5">
      <QuickGuideBanner
        title="Engineering PDF Report Generator"
        summary="Packages your active OpenDSS simulation numbers, localization error, and voltage/current charts into a downloadable PDF."
        steps={[
          'Run whichever modules you want included (or generate directly using automatic baseline load flow).',
          'Enter your name/notes and click Generate Engineering PDF Report, then click Download.',
        ]}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={handleSubmit} className="scada-panel space-y-4 p-4 lg:col-span-2">
          <div className="border-b border-[#192b45] pb-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Engineering PDF Report Generator
            </h2>
            <p className="text-[11px] text-slate-400">
              Compiles active OpenDSS simulation results, localization metrics, embedded Matplotlib voltage/current figures, observations, and conclusions into a downloadable PDF.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Prepared By / Engineering Unit
            </label>
            <input
              type="text"
              value={engineerName}
              onChange={(e) => setEngineerName(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Engineering Notes / Scope
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              <span>{loading ? 'Generating PDF...' : 'Generate Engineering PDF Report'}</span>
            </button>

            {generatedReport?.filename && (
              <a
                href={gridApi.getReportDownloadUrl(generatedReport.filename)}
                download={generatedReport.filename}
                className="inline-flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <Download className="h-4 w-4" />
                <span>Download {generatedReport.filename}</span>
              </a>
            )}
          </div>

          {generatedReport && (
            <div className="rounded-md border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <div className="flex items-center gap-2 font-semibold">
                <FileCheck2 className="h-4 w-4 text-emerald-400" />
                <span>Report Generated Successfully</span>
              </div>
              <div className="mt-1 font-mono-num text-[11px] text-emerald-300/90">
                File: {generatedReport.filename} · Size: {(generatedReport.size_bytes / 1024).toFixed(1)} KB · Generated: {generatedReport.generated_at}
              </div>
            </div>
          )}
        </form>

        <div className="scada-panel p-4 text-xs">
          <h3 className="mb-3 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Session Data Availability
          </h3>
          <p className="mb-3 text-[11px] text-slate-400">
            Modules already run in this session are included directly; any missing modules are automatically computed on demand or noted transparently.
          </p>
          <ul className="space-y-2">
            {readiness.map((item) => (
              <li
                key={item.label}
                className="scada-subpanel flex items-center justify-between px-3 py-2"
              >
                <span className="text-slate-200">{item.label}</span>
                <span
                  className={`font-mono-num rounded px-2 py-0.5 text-[10px] font-semibold ${
                    item.ready
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {item.ready ? 'READY' : 'AUTO / PENDING'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
