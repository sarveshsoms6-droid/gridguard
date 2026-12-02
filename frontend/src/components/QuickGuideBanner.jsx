import React, { useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle } from 'lucide-react';

export function QuickGuideBanner({ title, summary, steps = [], defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg border border-[#1d3456] bg-[#0a1526]/90 px-3.5 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <HelpCircle className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span className="truncate font-medium text-slate-200">
            <strong className="text-cyan-300">{title}:</strong> {summary}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-[#243d63] bg-[#0f1f36] px-2 py-0.5 text-[11px] font-medium text-cyan-300 hover:bg-[#162b4a]"
        >
          <span>{open ? 'Hide Steps' : 'How to Use'}</span>
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {open && steps.length > 0 && (
        <ol className="mt-2 list-decimal space-y-1 border-t border-[#182b47] pt-2 pl-5 text-[11px] leading-relaxed text-slate-300">
          {steps.map((s, idx) => (
            <li key={idx}>{s}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
