import {
  Activity,
  BarChart3,
  BookOpen,
  Cpu,
  Crosshair,
  FileText,
  Flame,
  GitFork,
  HeartPulse,
  LayoutDashboard,
  Network,
  Radar,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';

export const ROUTE_ALIASES = {
  faults: 'fault_localization',
  heatmap: 'fault_heatmap',
  performance: 'perf_evaluation',
  robustness: 'perf_robustness',
  critical_loads: 'recovery_critical',
  recovery: 'recovery_restoration',
};

export const SIDEBAR_ITEMS = [
  {
    id: 'overview',
    label: 'Overview',
    icon: LayoutDashboard,
    type: 'link',
    matchTabs: ['overview'],
  },
  {
    id: 'simulator',
    label: 'Network Simulator',
    icon: Network,
    type: 'link',
    matchTabs: ['simulator', 'digital_twin'],
  },
  {
    id: 'fault_analysis',
    label: 'Fault Analysis',
    icon: Zap,
    type: 'group',
    defaultTab: 'fault_detection',
    children: [
      { id: 'fault_detection', label: 'Fault Detection', icon: Activity },
      { id: 'fault_localization', label: 'Fault Localization', icon: Crosshair },
      { id: 'fault_heatmap', label: 'Fault Probability Heatmap', icon: Flame },
    ],
  },
  {
    id: 'sensors',
    label: 'Sensor Optimization',
    icon: Radar,
    type: 'link',
    matchTabs: ['sensors'],
  },
  {
    id: 'performance_robustness',
    label: 'Performance & Robustness',
    icon: BarChart3,
    type: 'group',
    defaultTab: 'perf_evaluation',
    children: [
      { id: 'perf_evaluation', label: 'Performance Evaluation', icon: BarChart3 },
      { id: 'perf_robustness', label: 'Robustness Analysis', icon: ShieldAlert },
    ],
  },
  {
    id: 'network_recovery',
    label: 'Network Recovery',
    icon: GitFork,
    type: 'group',
    defaultTab: 'recovery_critical',
    children: [
      { id: 'recovery_critical', label: 'Critical Load Analysis', icon: HeartPulse },
      { id: 'recovery_restoration', label: 'Restoration Analysis', icon: GitFork },
    ],
  },
  {
    id: 'resilience',
    label: 'Grid Resilience',
    icon: ShieldCheck,
    type: 'link',
    matchTabs: ['resilience'],
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: FileText,
    type: 'link',
    matchTabs: ['reports'],
  },
];

export const SECTION_TABS = {
  simulator: [
    { id: 'simulator', label: 'Load Flow & Single-Line Diagram', icon: Network },
    { id: 'digital_twin', label: 'Interactive Digital Twin', icon: Cpu },
  ],
  fault_analysis: [
    { id: 'fault_detection', label: 'Fault Detection', icon: Activity },
    { id: 'fault_localization', label: 'Fault Localization', icon: Crosshair },
    { id: 'fault_heatmap', label: 'Fault Probability Heatmap', icon: Flame },
  ],
  performance_robustness: [
    { id: 'perf_evaluation', label: 'Performance Evaluation', icon: BarChart3 },
    { id: 'perf_robustness', label: 'Robustness Analysis', icon: ShieldAlert },
  ],
  network_recovery: [
    { id: 'recovery_critical', label: 'Critical Load Analysis', icon: HeartPulse },
    { id: 'recovery_restoration', label: 'Restoration Analysis', icon: GitFork },
  ],
};

const ROUTE_TITLES = {
  overview: { title: 'Overview', icon: LayoutDashboard },
  simulator: { title: 'Network Simulator · Load Flow', icon: Network },
  digital_twin: { title: 'Network Simulator · Interactive Digital Twin', icon: Cpu },
  fault_detection: { title: 'Fault Analysis · Fault Detection', icon: Activity },
  fault_localization: { title: 'Fault Analysis · Fault Localization', icon: Crosshair },
  fault_heatmap: { title: 'Fault Analysis · Fault Probability Heatmap', icon: Flame },
  sensors: { title: 'Sensor Optimization', icon: Radar },
  perf_evaluation: { title: 'Performance & Robustness · Evaluation', icon: BarChart3 },
  perf_robustness: { title: 'Performance & Robustness · Robustness Analysis', icon: ShieldAlert },
  recovery_critical: { title: 'Network Recovery · Critical Load Analysis', icon: HeartPulse },
  recovery_restoration: { title: 'Network Recovery · Restoration Analysis', icon: GitFork },
  resilience: { title: 'Grid Resilience', icon: ShieldCheck },
  reports: { title: 'Reports', icon: FileText },
  settings: { title: 'Settings', icon: Settings },
  guide: { title: 'How It Works (User Guide)', icon: BookOpen },
};

/** Resolve legacy/alias tab keys to canonical route IDs. */
export function resolveRouteId(tabId) {
  if (!tabId) return 'overview';
  const normalized = ROUTE_ALIASES[tabId] || tabId;
  return ROUTE_TITLES[normalized] ? normalized : 'overview';
}

/** Return the header display metadata and parent group ID for a route. */
export function getRouteMeta(tabId) {
  const canonical = resolveRouteId(tabId);
  const group = SIDEBAR_ITEMS.find(
    (item) =>
      item.type === 'group' && item.children.some((child) => child.id === canonical)
  );
  return {
    id: canonical,
    title: ROUTE_TITLES[canonical]?.title || 'Overview',
    groupId: group?.id || null,
  };
}
