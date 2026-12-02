import React from 'react';
import { HelpCircle } from 'lucide-react';

export function MetricCard({
  label,
  value,
  unit,
  subtitle,
  icon: Icon,
  tone = 'cyan',
  tooltip,
}) {
  const toneStyles = {
    cyan: {
      border: 'border-cyan-500/25 hover:border-cyan-400/45',
      iconBg: 'bg-cyan-500/10 text-cyan-400',
      valueColor: 'text-slate-100',
    },
    blue: {
      border: 'border-blue-500/25 hover:border-blue-400/45',
      iconBg: 'bg-blue-500/10 text-blue-400',
      valueColor: 'text-slate-100',
    },
    green: {
      border: 'border-emerald-500/30 hover:border-emerald-400/50',
      iconBg: 'bg-emerald-500/10 text-emerald-400',
      valueColor: 'text-emerald-300',
    },
    amber: {
      border: 'border-amber-500/35 hover:border-amber-400/60',
      iconBg: 'bg-amber-500/10 text-amber-400',
      valueColor: 'text-amber-300',
    },
    red: {
      border: 'border-red-500/40 hover:border-red-400/70',
      iconBg: 'bg-red-500/15 text-red-400',
      valueColor: 'text-red-300',
    },
  };

  const styles = toneStyles[tone] || toneStyles.cyan;

  return (
    <div
      className={`scada-panel p-4 transition-colors ${styles.border}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <span>{label}</span>
          {tooltip && (
            <span title={tooltip} className="cursor-help text-slate-500 hover:text-cyan-400">
              <HelpCircle className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
        {Icon && (
          <div className={`rounded-md p-1.5 ${styles.iconBg}`}>
            <Icon className="h-4 w-4" />
          </div>
        )}
      </div>

      <div className="mt-2.5 flex items-baseline gap-1.5">
        <span className={`font-mono-num text-2xl font-semibold tracking-tight ${styles.valueColor}`}>
          {value}
        </span>
        {unit && <span className="font-mono-num text-xs text-slate-400">{unit}</span>}
      </div>

      {subtitle && (
        <div className="mt-1.5 truncate text-xs text-slate-400" title={subtitle}>
          {subtitle}
        </div>
      )}
    </div>
  );
}
