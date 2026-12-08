'use client';

import type { DragEvent } from 'react';

import {
  NEXUS_NODE_MIME,
  NexusNodeType,
} from './workflow-node-types';

type NodePaletteProps = {
  hasStartNode: boolean;
  onAddNode: (
    type: NexusNodeType,
  ) => void;
};

export function NodePalette({
  hasStartNode,
  onAddNode,
}: NodePaletteProps) {
  function handleDragStart(
    event: DragEvent<HTMLButtonElement>,
    type: NexusNodeType,
  ) {
    event.dataTransfer.setData(
      NEXUS_NODE_MIME,
      type,
    );

    event.dataTransfer.effectAllowed =
      'move';
  }

  return (
    <aside className="nexus-studio-palette shrink-0 overflow-y-auto p-3">
      <div className="mb-3">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
          Nodes
        </p>

        <p className="mt-2 text-xs leading-5 text-zinc-400">
          Drag nodes onto the canvas or click
          to add them.
        </p>
      </div>

      <div className="nexus-studio-palette-items grid gap-2">
        <button
          type="button"
          draggable={!hasStartNode}
          disabled={hasStartNode}
          onDragStart={(event) =>
            handleDragStart(
              event,
              'start',
            )
          }
          onClick={() =>
            onAddNode('start')
          }
          className="group w-full rounded-xl border border-zinc-800 bg-black p-3 text-left transition hover:border-zinc-700 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-900 bg-emerald-950/50">
              <div className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </div>

            <div className="min-w-0">
              <p className="text-sm font-medium text-zinc-200">
                Start
              </p>

              <p className="mt-0.5 text-xs text-zinc-400">
                Entry point
              </p>
            </div>
          </div>

          {hasStartNode && (
            <p className="mt-3 border-t border-zinc-900 pt-2 text-xs text-zinc-400">
              Already added
            </p>
          )}
        </button>

        <button
          type="button"
          draggable
          onDragStart={(event) =>
            handleDragStart(
              event,
              'httpRequest',
            )
          }
          onClick={() =>
            onAddNode('httpRequest')
          }
          className="group w-full rounded-xl border border-zinc-800 bg-black p-3 text-left transition hover:border-sky-900 hover:bg-zinc-900"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-900 bg-sky-950/50 text-[10px] font-semibold text-sky-300">
              HTTP
            </div>

            <div className="min-w-0">
              <p className="text-sm font-medium text-zinc-200">
                HTTP Request
              </p>

              <p className="mt-0.5 text-xs text-zinc-400">
                Call an API endpoint
              </p>
            </div>
          </div>
        </button>

        <button
          type="button"
          draggable
          onDragStart={(event) => handleDragStart(event, 'condition')}
          onClick={() => onAddNode('condition')}
          className="group w-full rounded-xl border border-zinc-800 bg-black p-3 text-left transition hover:border-amber-900 hover:bg-zinc-900"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-900 bg-amber-950/50 text-xs font-semibold text-amber-300">IF</div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-zinc-200">Condition</p>
              <p className="mt-0.5 text-xs text-zinc-400">Choose TRUE or FALSE</p>
            </div>
          </div>
        </button>

        <button
          type="button"
          draggable
          onDragStart={(event) =>
            handleDragStart(
              event,
              'end',
            )
          }
          onClick={() =>
            onAddNode('end')
          }
          className="group w-full rounded-xl border border-zinc-800 bg-black p-3 text-left transition hover:border-rose-900 hover:bg-zinc-900"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-900 bg-rose-950/50">
              <div className="h-2.5 w-2.5 rounded-sm bg-rose-400" />
            </div>

            <div className="min-w-0">
              <p className="text-sm font-medium text-zinc-200">
                End
              </p>

              <p className="mt-0.5 text-xs text-zinc-400">
                Completion point
              </p>
            </div>
          </div>
        </button>
      </div>
    </aside>
  );
}