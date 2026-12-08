'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useExecutionPolling } from '../../../components/execution/use-execution-polling';

type ExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED';

type Execution = {
  id: string;
  status: ExecutionStatus;

  workflowId: string | null;
  workflowVersionId: string | null;

  error: string | null;

  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;

  createdAt: string;
  updatedAt: string;

  workflow: {
    id: string;
    name: string;
    description: string | null;
  } | null;

  workflowVersion: {
    id: string;
    version: number;
    status: string;
    schemaVersion: number;
  } | null;

  _count: {
    steps: number;
  };
};

function formatDuration(
  durationMs: number | null,
) {
  if (durationMs === null) {
    return '—';
  }

  if (durationMs < 1000) {
    return `${durationMs} ms`;
  }

  return `${(
    durationMs / 1000
  ).toFixed(2)} s`;
}

function formatDate(
  value: string,
) {
  return new Intl.DateTimeFormat(
    undefined,
    {
      dateStyle: 'medium',
      timeStyle: 'short',
    },
  ).format(
    new Date(value),
  );
}

function getStatusStyles(
  status: ExecutionStatus,
) {
  switch (status) {
    case 'COMPLETED':
      return {
        badge:
          'border-emerald-900/60 bg-emerald-950/40 text-emerald-300',
        dot:
          'bg-emerald-400',
      };

    case 'FAILED':
      return {
        badge:
          'border-red-900/60 bg-red-950/40 text-red-300',
        dot:
          'bg-red-400',
      };

    case 'RUNNING':
      return {
        badge:
          'border-blue-900/60 bg-blue-950/40 text-blue-300',
        dot:
          'bg-blue-400',
      };

    case 'PENDING':
    default:
      return {
        badge:
          'border-amber-900/60 bg-amber-950/40 text-amber-300',
        dot:
          'bg-amber-400',
      };
  }
}

function getNextDelay(executions: Execution[]): number {
  return executions.some((execution) => execution.status === 'PENDING' || execution.status === 'RUNNING') ? 3000 : 10000;
}

export default function ExecutionsPage() {
  const { data, isLoading, error, refreshError } = useExecutionPolling<Execution[]>({
    endpoint: '/executions',
    getNextDelay,
    errorMessage: 'Unable to load execution history.',
  });
  const executions = data ?? [];
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const query = search.trim().toLowerCase();
  const visible = executions.filter(run => (status === 'ALL' || run.status === status) &&
    (!query || `${run.workflow?.name ?? 'Deleted workflow'} ${run.id}`.toLowerCase().includes(query)));

  const completedCount =
    executions.filter(
      (execution) =>
        execution.status ===
        'COMPLETED',
    ).length;

  const failedCount =
    executions.filter(
      (execution) =>
        execution.status ===
        'FAILED',
    ).length;

  const runningCount =
    executions.filter(
      (execution) =>
        execution.status ===
          'RUNNING' ||
        execution.status ===
          'PENDING',
    ).length;

  return (
    <div className="nexus-executions mx-auto w-full max-w-[1440px]">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200">Observability</p>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Executions</h1>
          <p className="mt-2 text-sm text-zinc-400">Monitor workflow runs, inspect step results and review execution history.</p></div>
        {!isLoading && !error && !refreshError && <p className="flex items-center gap-2 text-xs text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" />Live updates enabled</p>}
      </header>
      {refreshError && <p role="status" className="mb-4 rounded-xl border border-amber-900/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-300">{refreshError}</p>}
      <div className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Total executions" value={data ? executions.length : '—'} />
        <SummaryCard label="Completed" value={data ? completedCount : '—'} />
        <SummaryCard label="Running / Pending" value={data ? runningCount : '—'} />
        <SummaryCard label="Failed" value={data ? failedCount : '—'} />
      </div>
      <section className="nexus-execution-panel overflow-hidden rounded-xl border">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#293740] p-4">
          <div><h2 className="font-semibold text-white">Execution history</h2><p className="mt-1 text-xs text-zinc-400">{data ? `${visible.length} of ${executions.length} recorded` : 'Workspace history'}</p></div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <input aria-label="Search executions" placeholder="Search workflow or run ID…" value={search} onChange={e => setSearch(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-[#354650] bg-[#101820] px-3 py-2 text-sm text-zinc-100 sm:w-60" />
            <select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-[#354650] bg-[#101820] px-3 py-2 text-sm text-zinc-200">
              <option value="ALL">All statuses</option>{['COMPLETED','RUNNING','PENDING','FAILED'].map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
        </div>
        {error && <p role="alert" className="m-4 rounded-lg border border-red-900/50 bg-red-950/20 p-3 text-sm text-red-300">{error}</p>}
        {isLoading ? <p role="status" className="p-8 text-sm text-zinc-400">Loading executions…</p> : error && executions.length === 0 ? null : visible.length === 0 ? (
          <div className="p-10 text-center"><p className="font-medium text-zinc-200">{executions.length ? 'No matching executions' : 'No executions yet'}</p><p className="mt-2 text-sm text-zinc-400">{executions.length ? 'Try a different search or status.' : 'Execute a workflow and its run history will appear here.'}</p>
          {executions.length > 0 && <button type="button" onClick={() => {setSearch('');setStatus('ALL')}} className="mt-4 text-sm text-cyan-200 underline">Clear filters</button>}</div>
        ) : <div className="overflow-x-auto" role="region" aria-label="Execution history table" tabIndex={0}>
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="bg-[#101820] text-xs text-zinc-400"><tr>{['Workflow','Status','Version','Steps','Duration','Created','Details'].map(label => <th scope="col" key={label} className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}</tr></thead>
            <tbody>{visible.map(run => {const styles = getStatusStyles(run.status);return <tr key={run.id} className="border-t border-[#293740] transition-colors hover:bg-[#192730]">
              <td className="max-w-[280px] px-4 py-3"><Link href={`/executions/${run.id}`} className="block truncate font-medium text-zinc-100 hover:text-cyan-200">{run.workflow?.name ?? 'Deleted workflow'}</Link><span title={run.id} className="block truncate font-mono text-[11px] text-zinc-400">{run.id}</span>{run.error && <p className="mt-1 line-clamp-1 text-xs text-red-300">{run.error}</p>}</td>
              <td className="px-4 py-3"><span className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium ${styles.badge}`}><span className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} />{run.status}</span></td>
              <td className="px-4 py-3 text-zinc-300">{run.workflowVersion?.version ?? '—'}</td><td className="px-4 py-3 tabular-nums text-zinc-300">{run._count.steps}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-300">{formatDuration(run.durationMs)}</td><td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-400">{formatDate(run.createdAt)}</td>
              <td className="px-4 py-3"><Link href={`/executions/${run.id}`} aria-label={`Open execution ${run.id}`} className="whitespace-nowrap text-xs font-medium text-cyan-200 hover:underline">Open ↗</Link></td>
            </tr>})}</tbody>
          </table>
        </div>}
      </section>
    </div>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: number | string;
}) {
  return (
    <div className="nexus-execution-panel rounded-xl border p-4">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-400">
        {label}
      </p>

      <p className="mt-2 text-2xl tabular-nums font-semibold tracking-tight text-white">
        {value}
      </p>
    </div>
  );
}
