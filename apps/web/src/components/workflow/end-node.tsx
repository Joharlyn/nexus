'use client';

import type { NodeProps } from '@xyflow/react';
import { NodePorts } from './node-ports';

export function EndNode({
  selected,
}: NodeProps) {
  return (
    <div
      className={`relative nexus-studio-node nexus-node-end min-w-[180px] rounded-xl border bg-zinc-950 shadow-lg transition ${
        selected
          ? 'border-rose-500'
          : 'border-zinc-700'
      }`}
    >


      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-900 bg-rose-950/50">
          <div className="h-2.5 w-2.5 rounded-sm bg-rose-400" />
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-rose-400">
            Terminal
          </p>

          <p className="mt-0.5 text-sm font-semibold text-zinc-100">
            End
          </p>
        </div>
      </div>

      <div className="border-t border-zinc-800 px-4 py-2.5">
        <p className="text-xs text-zinc-400">
          Workflow completion point
        </p>
      </div>
      <NodePorts kind="end" />
    </div>
  );
}
