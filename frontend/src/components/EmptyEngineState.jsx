import React from 'react';
import { Cpu } from 'lucide-react';

export function EmptyEngineState({ title, description, actionLabel, onAction, loading }) {
  return (
    <div className="scada-panel flex flex-col items-center justify-center border-dashed border-slate-700/80 px-6 py-12 text-center">
      <div className="mb-3 rounded-full bg-blue-500/10 p-3 text-blue-400 ring-1 ring-blue-500/30">
        <Cpu className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
        {title}
      </h3>
      <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-slate-400">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          disabled={loading}
          className="mt-5 inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Executing OpenDSS...' : actionLabel}
        </button>
      )}
    </div>
  );
}
