import React from 'react';
import { AlertTriangle, CheckCircle2, OctagonAlert, Radio } from 'lucide-react';

export function StatusBadge({ status, size = 'md' }) {
  const normalized = (status || 'STANDBY').toUpperCase();

  let classes =
    'bg-slate-800/80 text-slate-300 border-slate-700';
  let Icon = Radio;

  if (normalized === 'NORMAL' || normalized === 'HEALTHY' || normalized === 'ONLINE') {
    classes = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
    Icon = CheckCircle2;
  } else if (normalized === 'WARNING' || normalized === 'DEGRADED' || normalized === 'MODERATE') {
    classes = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    Icon = AlertTriangle;
  } else if (
    normalized === 'FAULT DETECTED' ||
    normalized === 'FAULT' ||
    normalized === 'CRITICAL' ||
    normalized === 'OFFLINE' ||
    normalized === 'HIGH'
  ) {
    classes = 'bg-red-500/15 text-red-300 border-red-500/50';
    Icon = OctagonAlert;
  }

  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] gap-1'
      : 'px-3 py-1 text-xs gap-1.5';

  return (
    <span
      className={`inline-flex items-center rounded border font-semibold tracking-wider uppercase ${classes} ${sizeClasses}`}
    >
      <Icon className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      <span>{normalized}</span>
    </span>
  );
}
