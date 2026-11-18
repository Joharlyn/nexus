'use client';

import Link from 'next/link';
import type { Node } from '@xyflow/react';

import type {
  HttpMethod,
  HttpRequestNodeData,
} from './workflow-node-types';

export type ApiSummary = {
  id: string;
  name: string;
  baseUrl: string;
  description: string | null;
};

export type ApiEndpointSummary = {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  description: string | null;
  apiId: string;
};

type WorkflowInspectorProps = {
  selectedNode: Node | null;
  apis: ApiSummary[];
  endpoints: ApiEndpointSummary[];
  isLoadingApis: boolean;
  isLoadingEndpoints: boolean;
  registryError: string;
  onApiChange: (
    nodeId: string,
    apiId: string,
  ) => void;
  onEndpointChange: (
    nodeId: string,
    endpointId: string,
  ) => void;
};

export function WorkflowInspector({
  selectedNode,
  apis,
  endpoints,
  isLoadingApis,
  isLoadingEndpoints,
  registryError,
  onApiChange,
  onEndpointChange,
}: WorkflowInspectorProps) {
  if (!selectedNode) {
    return (
      <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-950 p-5">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
          Inspector
        </p>

        <div className="mt-8">
          <p className="text-sm text-zinc-400">
            No node selected
          </p>

          <p className="mt-2 text-xs leading-5 text-zinc-600">
            Select a node on the canvas to
            configure it.
          </p>
        </div>
      </aside>
    );
  }

  if (selectedNode.type === 'start') {
    return (
      <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-950 p-5">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
          Inspector
        </p>

        <div className="mt-6">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-emerald-400">
            Trigger
          </p>

          <h3 className="mt-1 text-lg font-semibold">
            Start
          </h3>

          <p className="mt-3 text-sm leading-6 text-zinc-500">
            Entry point for this workflow.
          </p>

          <div className="mt-6 rounded-xl border border-zinc-800 bg-black p-4">
            <p className="text-xs text-zinc-500">
              Rules
            </p>

            <div className="mt-3 space-y-2 text-xs leading-5 text-zinc-400">
              <p>
                • Only one Start node is allowed.
              </p>

              <p>
                • Start cannot receive incoming
                connections.
              </p>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  if (selectedNode.type === 'end') {
    return (
      <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-950 p-5">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
          Inspector
        </p>

        <div className="mt-6">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-rose-400">
            Terminal
          </p>

          <h3 className="mt-1 text-lg font-semibold">
            End
          </h3>

          <p className="mt-3 text-sm leading-6 text-zinc-500">
            Marks a completion point in the
            workflow.
          </p>

          <div className="mt-6 rounded-xl border border-zinc-800 bg-black p-4">
            <p className="text-xs text-zinc-500">
              Rules
            </p>

            <div className="mt-3 space-y-2 text-xs leading-5 text-zinc-400">
              <p>
                • End can receive incoming
                connections.
              </p>

              <p>
                • End cannot create outgoing
                connections.
              </p>

              <p>
                • A workflow may contain multiple
                End nodes.
              </p>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  if (selectedNode.type === 'httpRequest') {
    const data =
      selectedNode.data as HttpRequestNodeData;

    return (
      <aside className="w-72 shrink-0 overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-5">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
          Inspector
        </p>

        <div className="mt-6">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-sky-400">
            Action
          </p>

          <h3 className="mt-1 text-lg font-semibold">
            HTTP Request
          </h3>

          <p className="mt-3 text-sm leading-6 text-zinc-500">
            Choose an API and one of its registered
            endpoints.
          </p>
        </div>

        {registryError && (
          <p className="mt-5 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-xs text-red-300">
            {registryError}
          </p>
        )}

        <div className="mt-6 space-y-5">
          <div>
            <label
              htmlFor="workflow-api"
              className="mb-2 block text-xs font-medium text-zinc-400"
            >
              API
            </label>

            <select
              id="workflow-api"
              value={data.apiId ?? ''}
              disabled={isLoadingApis}
              onChange={(event) =>
                onApiChange(
                  selectedNode.id,
                  event.target.value,
                )
              }
              className="w-full rounded-lg border border-zinc-800 bg-black px-3 py-2.5 text-sm text-zinc-300 outline-none focus:border-zinc-600 disabled:opacity-50"
            >
              <option value="">
                {isLoadingApis
                  ? 'Loading APIs...'
                  : 'Select an API'}
              </option>

              {apis.map((api) => (
                <option
                  key={api.id}
                  value={api.id}
                >
                  {api.name}
                </option>
              ))}
            </select>

            {!isLoadingApis &&
              apis.length === 0 && (
                <p className="mt-2 text-xs leading-5 text-zinc-600">
                  No APIs are registered.{' '}
                  <Link
                    href="/apis"
                    className="text-zinc-400 underline underline-offset-2 hover:text-white"
                  >
                    Open API Registry
                  </Link>
                </p>
              )}
          </div>

          <div>
            <label
              htmlFor="workflow-endpoint"
              className="mb-2 block text-xs font-medium text-zinc-400"
            >
              Endpoint
            </label>

            <select
              id="workflow-endpoint"
              value={data.endpointId ?? ''}
              disabled={
                !data.apiId ||
                isLoadingEndpoints
              }
              onChange={(event) =>
                onEndpointChange(
                  selectedNode.id,
                  event.target.value,
                )
              }
              className="w-full rounded-lg border border-zinc-800 bg-black px-3 py-2.5 text-sm text-zinc-300 outline-none focus:border-zinc-600 disabled:opacity-50"
            >
              <option value="">
                {!data.apiId
                  ? 'Select an API first'
                  : isLoadingEndpoints
                    ? 'Loading endpoints...'
                    : 'Select an endpoint'}
              </option>

              {endpoints.map((endpoint) => (
                <option
                  key={endpoint.id}
                  value={endpoint.id}
                >
                  {endpoint.method}{' '}
                  {endpoint.path}
                </option>
              ))}
            </select>
          </div>
        </div>

        {data.endpointId && (
          <div className="mt-6 rounded-xl border border-zinc-800 bg-black p-4">
            <p className="text-xs text-zinc-500">
              Request
            </p>

            <div className="mt-3 flex items-center gap-2">
              <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-300">
                {data.method}
              </span>

              <span className="text-xs text-zinc-400">
                {data.apiName}
              </span>
            </div>

            <p className="mt-3 break-all font-mono text-xs leading-5 text-zinc-500">
              {data.baseUrl}
              {data.path}
            </p>
          </div>
        )}
      </aside>
    );
  }

  return null;
}