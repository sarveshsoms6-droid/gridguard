import React from 'react';
import { BookOpen, Cpu, Moon, Sliders, Sun } from 'lucide-react';
import { useTheme } from '../context/themeContext';

export function SettingsPage({
  activeSensors,
  topology,
  backendHealth,
  settings,
  onUpdateSettings,
}) {
  const { theme, setTheme } = useTheme();

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="scada-panel space-y-4 p-4">
          <h2 className="flex items-center gap-2 border-b border-[#192b45] pb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Sliders className="h-4 w-4 text-cyan-400" />
            <span>Display Theme &amp; Detection Thresholds</span>
          </h2>

          <div className="space-y-3 text-xs">
            <div className="scada-subpanel flex items-center justify-between gap-3 p-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Interface Theme
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Switch between Dark SCADA control room and crisp Light mode
                </div>
              </div>
              <div className="inline-flex rounded-md border border-[#22395b] bg-[#0a1322] p-0.5">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                    theme === 'dark'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Moon className="h-3 w-3" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                    theme === 'light'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sun className="h-3 w-3" />
                  <span>Light</span>
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Fault Detection Voltage-Drop Threshold (pu)
              </label>
              <input
                type="number"
                min="0.01"
                max="0.2"
                step="any"
                value={settings.voltageDropThresholdPu}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    voltageDropThresholdPu: parseFloat(e.target.value) || 0.03,
                  })
                }
                className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                ANSI Undervoltage Warning Limit (pu L-N)
              </label>
              <input
                type="number"
                min="0.88"
                max="0.98"
                step="any"
                value={settings.ansiMinPu}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ansiMinPu: parseFloat(e.target.value) || 0.95,
                  })
                }
                className="font-mono-num mt-1 w-full rounded-md border border-[#24395a] bg-[#0a1322] px-3 py-2 text-slate-100"
              />
            </div>

            <div className="scada-subpanel p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Active Monitored Sensor Buses ({activeSensors.length})
              </div>
              <div className="mt-1.5 font-mono-num text-[11px] text-cyan-300">
                {activeSensors.join(', ') || 'None'}
              </div>
            </div>
          </div>
        </div>

        <div className="scada-panel space-y-4 p-4">
          <h2 className="flex items-center gap-2 border-b border-[#192b45] pb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Cpu className="h-4 w-4 text-blue-400" />
            <span>OpenDSS Engine &amp; Network Base Parameters</span>
          </h2>
          <div className="space-y-2 font-mono-num text-xs">
            <div className="scada-subpanel flex justify-between px-3 py-2">
              <span className="text-slate-400">OpenDSS Engine</span>
              <span className="text-emerald-300">
                {backendHealth?.opendss_available ? 'Connected' : 'Unavailable'}
              </span>
            </div>
            <div className="scada-subpanel flex justify-between px-3 py-2">
              <span className="text-slate-400">OpenDSS Version</span>
              <span className="text-slate-200">{backendHealth?.opendss_version || '—'}</span>
            </div>
            <div className="scada-subpanel flex justify-between px-3 py-2">
              <span className="text-slate-400">Selected Network</span>
              <span className="text-cyan-300">{topology?.name || '—'}</span>
            </div>
            <div className="scada-subpanel flex justify-between px-3 py-2">
              <span className="text-slate-400">Line-to-Line Base Voltage</span>
              <span className="text-slate-200">{topology ? `${topology.base_kv_ll} kV` : '—'}</span>
            </div>
            <div className="scada-subpanel flex justify-between px-3 py-2">
              <span className="text-slate-400">Line-to-Neutral Base Voltage</span>
              <span className="text-slate-200">
                {topology ? `${topology.base_kv_ln.toFixed(4)} kV` : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Documented Engineering Assumptions & Limitations */}
      <div className="scada-panel p-4 text-xs">
        <h2 className="mb-3 flex items-center gap-2 border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
          <BookOpen className="h-4 w-4" />
          <span>Documented Engineering Assumptions &amp; Scope Limitations</span>
        </h2>
        <ul className="list-disc space-y-2 pl-5 leading-relaxed text-slate-300">
          <li>
            <strong>Steady-State Phasor Simulation:</strong> OpenDSS Snapshot power-flow computes fundamental-frequency (60 Hz) RMS phasor voltages and currents. Sub-cycle electromagnetic transients (EMT) and wavelet-transformed time-domain High-Impedance Fault (HIF) arcing waveforms are outside fundamental phasor modeling and designated as future time-domain extension.
          </li>
          <li>
            <strong>Voltage Conventions:</strong> Per-unit bus voltages are referenced to nominal phase-to-neutral (L-N) base kV (<code className="text-cyan-300">V_LL / √3</code>), while line-to-line voltages (<code className="text-cyan-300">V_AB, V_BC, V_CA</code>) are computed directly from complex phase phasor differences.
          </li>
          <li>
            <strong>IEEE 33-Bus Spatial Distances:</strong> Baran &amp; Wu (1989) defines lumped branch R and X in Ohms without physical line lengths; nominal route lengths are scaled consistently from conductor resistance while preserving exact total branch impedance <code className="text-cyan-300">R + jX</code> in OpenDSS.
          </li>
          <li>
            <strong>Sensor Optimization:</strong> Uses Greedy Submodular + 1-Swap Local Search over observability and pairwise signature separability; global optimality is not claimed unless exhaustive enumeration is explicitly indicated.
          </li>
          <li>
            <strong>Restoration Switching:</strong> Network recovery assumes automated sectionalizing switches at branch boundaries and evaluates topological radiality plus OpenDSS voltage/ampacity constraints. Radial feeders without alternate tie paths (such as IEEE 13-bus) cannot backfeed downstream islands.
          </li>
        </ul>
      </div>
    </div>
  );
}
