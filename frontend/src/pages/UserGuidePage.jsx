import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Cpu,
  FileText,
  Flame,
  GitFork,
  HeartPulse,
  HelpCircle,
  Network,
  Radar,
  ShieldCheck,
  Zap,
} from 'lucide-react';

const WORKFLOW_STEPS = [
  {
    step: 'Step 1',
    title: 'Choose a Power Grid & Run Load Flow',
    tab: 'simulator',
    icon: Network,
    color: 'text-cyan-400 bg-cyan-500/15',
    plain:
      'Pick either IEEE 33-Bus (large feeder with backup paths) or IEEE 13-Bus (smaller unbalanced feeder) in the left sidebar, then click RUN LOAD FLOW. Think of this as checking normal electricity pressure (voltage) and traffic (current) at every node.',
  },
  {
    step: 'Step 2',
    title: 'Explore the Live Digital Twin',
    tab: 'digital_twin',
    icon: Cpu,
    color: 'text-blue-400 bg-blue-500/15',
    plain:
      'View the interactive map of the simulated power grid. Green lines are healthy, yellow means mild voltage/load warning, orange means high stress, and red means faulted. Click any bus, line, or blue "S" sensor dot to inspect live numbers.',
  },
  {
    step: 'Step 3',
    title: 'Detect & Locate a Short-Circuit Fault',
    tab: 'fault_localization',
    icon: Zap,
    color: 'text-red-400 bg-red-500/15',
    plain:
      'Simulate a broken wire or short-circuit (LG, LL, LLG, or LLL) under Fault Analysis (Fault Detection & Fault Localization tabs). The localization algorithm only sees readings from sparse sensors and estimates where the fault occurred in kilometers.',
  },
  {
    step: 'Step 4',
    title: 'Inspect the Fault Probability Heatmap',
    tab: 'fault_heatmap',
    icon: Flame,
    color: 'text-orange-400 bg-orange-500/15',
    plain:
      'Inside Fault Analysis → Fault Probability Heatmap, inspect normalized suspicion scores coloring every branch from Green (low suspicion) to Red (highest suspicion) and compare scenarios.',
  },
  {
    step: 'Step 5',
    title: 'Optimize Sensors, Prioritize Loads & Restore Power',
    tab: 'recovery_critical',
    icon: HeartPulse,
    color: 'text-rose-400 bg-rose-500/15',
    plain:
      'Sensor Optimization picks the best buses for limited sensors. Inside Network Recovery, Critical Load Analysis ranks Hospitals & Water Plants first, and Restoration Analysis tests backup tie switches around the broken line.',
  },
  {
    step: 'Step 6',
    title: 'Check Overall Grid Resilience & Download PDF Report',
    tab: 'resilience',
    icon: ShieldCheck,
    color: 'text-emerald-400 bg-emerald-500/15',
    plain:
      'Grid Resilience combines accuracy, sensors, critical load recovery, robustness, and response speed into a 0–100 score. Finally, open Reports to download a clean engineering PDF with charts.',
  },
];

const GLOSSARY = [
  {
    term: 'Bus (Node)',
    desc: 'A junction point in the power grid (just like a vertex in a graph) where lines meet or customers connect.',
  },
  {
    term: 'Branch (Edge)',
    desc: 'A power cable, overhead line, transformer, or switch connecting two buses.',
  },
  {
    term: 'Voltage in "pu" (Per-Unit)',
    desc: 'A normalized voltage ratio where 1.00 pu = 100% ideal nominal voltage. Safe utility range is 0.95 to 1.05 pu; below 0.95 is a warning.',
  },
  {
    term: 'Fault Types (LG, LL, LLG, LLL)',
    desc: 'LG = 1 phase wire touches ground (most common); LL = 2 wires short together; LLG = 2 wires touch ground; LLL = all 3 phases short together (most severe).',
  },
  {
    term: 'Tie Switch (Normally Open)',
    desc: 'A backup switch left open during normal days. If a line breaks, closing a tie switch lets electricity flow from another path to restore power.',
  },
  {
    term: 'Z-Bus Signature Localization',
    desc: 'Uses the grid impedance matrix (Ohm’s law in matrix form) to match the voltage drop pattern seen by sensors against every possible fault point.',
  },
  {
    term: 'Normalized Suspicion Score',
    desc: 'A relative score (0–100%) showing how strongly sensor readings point to each branch. It sums to 100% across branches and is never hardcoded from ground truth.',
  },
  {
    term: 'Grid Resilience Score (0–100)',
    desc: 'Weighted score: 25% Fault Localization + 20% Sensor Coverage + 25% Critical Load Restoration + 20% Robustness + 10% Recovery Speed.',
  },
];

export function UserGuidePage({ onNavigate }) {
  return (
    <div className="space-y-5">
      {/* Hero Intro */}
      <div className="scada-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Beginner-Friendly User Manual</span>
            </div>
            <h2 className="mt-3 text-lg font-bold tracking-tight text-slate-100">
              Welcome to GRIDGUARD 2.0 — How This Platform Works
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Think of a city power grid as a <strong>weighted graph</strong> where electricity flows from a main substation to homes and hospitals. When a storm or short-circuit breaks a line, utility engineers only have sensors on a few buses. <strong>GRIDGUARD 2.0</strong> simulates real AC physics in Python (using <strong>OpenDSS</strong>), detects and locates faults using graph + matrix math, visualizes suspicion heatmaps, and checks how to restore critical buildings like hospitals.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Network className="h-3.5 w-3.5" />
              <span>Start in Simulator</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fault_localization')}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Try Fault Lab</span>
            </button>
          </div>
        </div>
      </div>

      {/* 6-Step Guided Walkthrough */}
      <div className="scada-panel p-5">
        <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
          <HelpCircle className="h-4 w-4" />
          <span>6-Step Guided Walkthrough (Click Any Card to Open That Module)</span>
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="scada-subpanel flex flex-col justify-between p-4 transition hover:border-blue-500/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num text-[11px] font-bold uppercase text-cyan-400">
                      {item.step}
                    </span>
                    <span className={`rounded-md p-1.5 ${item.color}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <h4 className="mt-2 text-sm font-semibold text-slate-100">{item.title}</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{item.plain}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(item.tab)}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-400 hover:text-cyan-300"
                >
                  <span>Open Module</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Plain-English Glossary + Quick Tips */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="scada-panel p-5 lg:col-span-2">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Plain-English Engineering Glossary
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {GLOSSARY.map((g) => (
              <div key={g.term} className="scada-subpanel p-3">
                <div className="text-xs font-semibold text-slate-100">{g.term}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{g.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="scada-panel space-y-3 p-5 text-xs">
          <h3 className="border-b border-[#192b45] pb-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            Helpful Tips &amp; Common Questions
          </h3>
          <div className="scada-subpanel p-3">
            <div className="font-semibold text-slate-100">
              Why does IEEE 33-Bus show a WARNING badge on startup?
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              In the standard IEEE 33-bus feeder, the far-end buses (around Bus 18) naturally drop to ~0.91 pu under full load, which is below the 0.95 pu utility target—so the dashboard honestly flags it as WARNING.
            </p>
          </div>
          <div className="scada-subpanel p-3">
            <div className="font-semibold text-slate-100">
              Why can&apos;t I put an LLL fault on branch 684611 in IEEE 13-Bus?
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Branch 684611 only has 1 wire (Phase C), so a 3-phase (LLL) short-circuit is physically impossible there—the app automatically filters valid fault types for you.
            </p>
          </div>
          <div className="scada-subpanel p-3">
            <div className="font-semibold text-slate-100">
              Why does IEEE 13-Bus say &quot;Restoration Unsupported&quot;?
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              IEEE 13-Bus is a single-tree feeder with zero backup tie switches. IEEE 33-Bus has 5 backup tie switches (`T1–T5`), so it CAN restore downstream hospitals &amp; loads!
            </p>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('fault_heatmap')}
              className="inline-flex items-center gap-1 rounded border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400"
            >
              <Flame className="h-3 w-3 text-amber-400" /> Fault Heatmap
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sensors')}
              className="inline-flex items-center gap-1 rounded border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400"
            >
              <Radar className="h-3 w-3 text-cyan-400" /> Sensors
            </button>
            <button
              type="button"
              onClick={() => onNavigate('recovery_restoration')}
              className="inline-flex items-center gap-1 rounded border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400"
            >
              <GitFork className="h-3 w-3 text-emerald-400" /> Recovery
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 rounded border border-[#24395a] bg-[#0a1322] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400"
            >
              <FileText className="h-3 w-3 text-blue-400" /> PDF Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
