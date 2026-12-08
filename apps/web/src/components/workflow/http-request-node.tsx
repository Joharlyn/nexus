'use client';

import type { NodeProps } from '@xyflow/react';
import { NodePorts } from './node-ports';

import type {
  HttpRequestNodeData,
} from './workflow-node-types';

export function HttpRequestNode({
  selected,
  data,
}: NodeProps) {
  const nodeData =
    data as HttpRequestNodeData;

  const isConfigured =
    Boolean(nodeData.apiId) &&
    Boolean(nodeData.endpointId);

  return (
    <div
      className={`relative nexus-studio-node nexus-node-http min-w-[220px] rounded-xl border bg-zinc-950 shadow-lg transition ${
        selected
          ? 'border-sky-500'
          : 'border-zinc-700'
      }`}
    >


      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-900 bg-sky-950/50 text-xs font-semibold text-sky-300">
          HTTP
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-sky-400">
            HTTP Request
          </p>

          <p className="mt-0.5 truncate text-sm font-semibold text-zinc-100">
            {isConfigured
              ? nodeData.label
              : 'Configure request'}
          </p>
        </div>
      </div>

      <div className="border-t border-zinc-800 px-4 py-3">
        {isConfigured ? (
          <>
            <div className="flex items-center gap-2">
              <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-300">
                {nodeData.method}
              </span>

              <span className="truncate text-xs text-zinc-400">
                {nodeData.apiName}
              </span>
            </div>

            <p className="mt-2 truncate font-mono text-xs text-zinc-400">
              {nodeData.path}
            </p>
          </>
        ) : (
          <p className="text-xs text-amber-400">
            API and endpoint required
          </p>
        )}
      </div>


      <NodePorts kind="httpRequest" />
    </div>
  );
}
