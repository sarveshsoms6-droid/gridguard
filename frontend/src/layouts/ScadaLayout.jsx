import React, { useState } from 'react';
import {
  Activity,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Menu,
  Moon,
  Settings,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { useTheme } from '../context/themeContext';
import { SIDEBAR_ITEMS, getRouteMeta } from '../config/navigation';

export function ScadaLayout({
  activeTab,
  onTabChange,
  networks,
  selectedNetworkId,
  onSelectNetwork,
  networkStatus,
  backendHealth,
  lastSimTimestamp,
  toast,
  onDismissToast,
  children,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState({
    fault_analysis: true,
    performance_robustness: true,
    network_recovery: true,
  });
  const { isDark, toggleTheme } = useTheme();

  const routeMeta = getRouteMeta(activeTab);
  const selectedNetwork = networks.find((n) => n.id === selectedNetworkId);

  const toggleGroup = (groupId) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const handleSelectNav = (tabId, groupId = null) => {
    if (groupId) {
      setExpandedGroups((prev) => ({ ...prev, [groupId]: true }));
    }
    onTabChange(tabId);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-[#1a2b46] bg-[#08101d]">
      {/* Brand */}
      <div className="flex items-center gap-3 border-b border-[#1a2b46] px-4 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600/20 text-cyan-400 ring-1 ring-cyan-500/40">
          <Activity className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold tracking-wider text-slate-100">
            GRIDGUARD 2.0
          </div>
          <div className="truncate text-[10px] font-medium uppercase tracking-widest text-cyan-400/90">
            SCADA Fault Intelligence
          </div>
        </div>
      </div>

      {/* Feeder Selector */}
      <div className="border-b border-[#1a2b46] px-4 py-3">
        <label
          htmlFor="sidebar-network-select"
          className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400"
        >
          Active Distribution Feeder
        </label>
        <select
          id="sidebar-network-select"
          value={selectedNetworkId}
          onChange={(e) => onSelectNetwork(e.target.value)}
          className="mt-1.5 w-full rounded-md border border-[#23385a] bg-[#0d1829] px-2.5 py-1.5 text-xs font-medium text-slate-100 outline-none focus:border-blue-500"
        >
          {networks.length === 0 ? (
            <option value={selectedNetworkId}>Loading feeders...</option>
          ) : (
            networks.map((net) => (
              <option key={net.id} value={net.id}>
                {net.name}
              </option>
            ))
          )}
        </select>
        {selectedNetwork && (
          <div className="mt-2 flex items-center justify-between font-mono-num text-[11px] text-slate-400">
            <span>{selectedNetwork.base_kv_ll} kV L-L</span>
            <span>
              {selectedNetwork.bus_count}B / {selectedNetwork.branch_count}L
            </span>
          </div>
        )}
      </div>

      {/* 8-Section Collapsible Navigation */}
      <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;

          if (item.type === 'group') {
            const isGroupActive = routeMeta.groupId === item.id;
            const isOpen = Boolean(expandedGroups[item.id]);

            return (
              <div key={item.id} className="space-y-0.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (!isGroupActive && !isOpen) {
                      handleSelectNav(item.defaultTab, item.id);
                    } else {
                      toggleGroup(item.id);
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors ${
                    isGroupActive
                      ? isOpen
                        ? 'bg-[#0d192b] text-slate-100'
                        : 'bg-blue-600/20 text-cyan-300 ring-1 ring-blue-500/40'
                      : 'text-slate-400 hover:bg-[#111e33] hover:text-slate-100'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isGroupActive ? 'text-cyan-400' : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  )}
                </button>

                {isOpen && (
                  <div className="ml-3.5 space-y-0.5 border-l border-[#1a2b46] pl-2.5 pt-0.5">
                    {item.children.map((child) => {
                      const ChildIcon = child.icon;
                      const isChildActive = routeMeta.id === child.id;
                      return (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => handleSelectNav(child.id, item.id)}
                          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors ${
                            isChildActive
                              ? 'bg-blue-600/20 text-cyan-300 ring-1 ring-blue-500/40'
                              : 'text-slate-400 hover:bg-[#111e33] hover:text-slate-100'
                          }`}
                        >
                          <ChildIcon
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isChildActive ? 'text-cyan-400' : 'text-slate-500'
                            }`}
                          />
                          <span className="truncate">{child.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          const active = item.matchTabs.includes(routeMeta.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors ${
                active
                  ? 'bg-blue-600/20 text-cyan-300 ring-1 ring-blue-500/40'
                  : 'text-slate-400 hover:bg-[#111e33] hover:text-slate-100'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? 'text-cyan-400' : 'text-slate-500'
                }`}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Engine Status Footer */}
      <div className="border-t border-[#1a2b46] p-3 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">OpenDSS Engine</span>
          <span
            className={`inline-flex items-center gap-1.5 font-mono-num font-semibold ${
              backendHealth?.opendss_available ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                backendHealth?.opendss_available ? 'bg-emerald-400' : 'bg-red-400'
              }`}
            />
            {backendHealth?.opendss_available ? 'READY' : 'UNAVAILABLE'}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between font-mono-num text-slate-500">
          <span>Solver</span>
          <span>{backendHealth?.opendss_version ? 'OpenDSSDirect' : 'Checking...'}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#060b14] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-64">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top SCADA Header Bar */}
        <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-[#1a2b46] bg-[#08111f] px-4 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold tracking-wide text-slate-100">
                  {routeMeta.title}
                </h1>
                <span className="hidden shrink-0 rounded border border-[#213554] bg-[#0e1a2d] px-2 py-0.5 font-mono-num text-[11px] text-cyan-300 sm:inline-block">
                  {selectedNetwork?.name || selectedNetworkId.toUpperCase()}
                </span>
              </div>
              <div className="hidden truncate text-[11px] text-slate-400 md:block">
                {selectedNetwork
                  ? `${selectedNetwork.description} · Base ${selectedNetwork.base_kv_ll} kV L-L (${selectedNetwork.base_kv_ln.toFixed(3)} kV L-N)`
                  : 'Waiting for distribution network metadata...'}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => handleSelectNav('guide')}
              className={`hidden items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition sm:inline-flex ${
                routeMeta.id === 'guide'
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-[#22395b] bg-[#0e1b30] text-cyan-300 hover:border-cyan-400/60 hover:bg-[#132440]'
              }`}
              title="Open Beginner User Manual & Walkthrough"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>How It Works</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#22395b] bg-[#0e1b30] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:bg-[#132440]"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDark ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-blue-400" />
              )}
              <span className="hidden md:inline">{isDark ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectNav('settings')}
              className={`inline-flex items-center justify-center rounded-md border p-1.5 transition ${
                routeMeta.id === 'settings'
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                  : 'border-[#22395b] bg-[#0e1b30] text-slate-300 hover:border-cyan-400/60 hover:bg-[#132440] hover:text-cyan-300'
              }`}
              title="Settings & Engineering Assumptions"
              aria-label="Open Settings"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>

            {lastSimTimestamp && (
              <div className="hidden items-center gap-1.5 font-mono-num text-[11px] text-slate-400 xl:flex">
                <Sliders className="h-3.5 w-3.5 text-cyan-400" />
                <span>Last solve: {lastSimTimestamp}</span>
              </div>
            )}

            <StatusBadge status={networkStatus} />
          </div>
        </header>

        {/* Status Notification Toast */}
        {toast && (
          <div
            className={`mx-4 mt-3 flex items-center justify-between rounded-md border px-3.5 py-2 text-xs ${
              toast.type === 'error'
                ? 'border-red-500/40 bg-red-500/10 text-red-200'
                : toast.type === 'warning'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={onDismissToast}
              className="ml-4 rounded p-0.5 hover:bg-slate-500/20"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Content Viewport */}
        <main className="flex-1 overflow-y-auto p-4 md:p-5">{children}</main>
      </div>
    </div>
  );
}
