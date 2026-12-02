import React from 'react';

/** Compact top segmented tab bar used by grouped workspaces. */
export function SectionTabs({ tabs, activeTab, onChange }) {
  return (
    <div
      role="tablist"
      className="scada-panel flex flex-wrap items-center gap-1.5 p-1.5"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition ${
              isActive
                ? 'bg-blue-600/20 text-cyan-300 ring-1 ring-blue-500/40'
                : 'text-slate-400 hover:bg-[#111e33] hover:text-slate-100'
            }`}
          >
            {Icon && (
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  isActive ? 'text-cyan-400' : 'text-slate-500'
                }`}
              />
            )}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
