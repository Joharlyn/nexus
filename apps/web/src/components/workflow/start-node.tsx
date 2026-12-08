'use client';

import type { NodeProps } from '@xyflow/react';
import { NodePorts } from './node-ports';

export function StartNode({
  selected,
}: NodeProps) {
  return (
    <div
      className={`relative nexus-studio-node nexus-node-start min-w-[180px] rounded-xl border bg-zinc-950 shadow-lg transition ${
        selected
          ? 'border-emerald-500'
          : 'border-zinc-700'
      }`}
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-900 bg-emerald-950/50">
          <div className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-emerald-400">
            Trigger
          </p>

          <p className="mt-0.5 text-sm font-semibold text-zinc-100">
            Start
          </p>
        </div>
      </div>

      <div className="border-t border-zinc-800 px-4 py-2.5">
        <p className="text-xs text-zinc-400">
          Workflow entry point
        </p>
      </div>


      <NodePorts kind="start" />
    </div>
  );
}
