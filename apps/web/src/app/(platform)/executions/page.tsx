'use client';

import Link from 'next/link';
import {
  useEffect,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';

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

export default function ExecutionsPage() {
  const router = useRouter();

  const [
    executions,
    setExecutions,
  ] = useState<Execution[]>([]);

  const [
    isLoading,
    setIsLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState('');

  useEffect(() => {
    async function loadExecutions() {
      const token =
        localStorage.getItem(
          'nexus_access_token',
        );

      if (!token) {
        router.replace('/login');
        return;
      }

      try {
        const response =
          await fetch(
            `${process.env.NEXT_PUBLIC_API_URL}/executions`,
            {
              headers: {
                Authorization:
                  `Bearer ${token}`,
              },
            },
          );

        if (
          response.status === 401
        ) {
          localStorage.removeItem(
            'nexus_access_token',
          );

          router.replace('/login');
          return;
        }

        if (!response.ok) {
          throw new Error(
            'Unable to load executions.',
          );
        }

        const data:
          Execution[] =
          await response.json();

        setExecutions(data);
      } catch {
        setError(
          'Unable to load execution history.',
        );
      } finally {
        setIsLoading(false);
      }
    }

    void loadExecutions();
  }, [router]);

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
    <div className="max-w-6xl">
      <div className="mb-10">
        <p className="mb-2 text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">
          Observability
        </p>

        <h1 className="text-4xl font-semibold tracking-tight text-white">
          Executions
        </h1>

        <p className="mt-3 max-w-2xl text-zinc-400">
          Monitor workflow runs,
          inspect step results and
          review execution history
          across your workspace.
        </p>
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label="Total executions"
          value={
            executions.length
          }
        />

        <SummaryCard
          label="Completed"
          value={completedCount}
        />

        <SummaryCard
          label="Running / Pending"
          value={runningCount}
        />

        <SummaryCard
          label="Failed"
          value={failedCount}
        />
      </div>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Execution history
            </h2>

            <p className="mt-1 text-sm text-zinc-500">
              {executions.length}{' '}
              {executions.length === 1
                ? 'execution'
                : 'executions'}{' '}
              recorded
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-500">
            Loading executions...
          </div>
        ) : executions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/50 px-6 py-16 text-center">
            <p className="text-sm font-medium text-zinc-300">
              No executions yet
            </p>

            <p className="mt-2 text-sm text-zinc-600">
              Execute a workflow and
              its run history will
              appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {executions.map(
              (execution) => {
                const styles =
                  getStatusStyles(
                    execution.status,
                  );

                return (
                  <Link
                    key={
                      execution.id
                    }
                    href={`/executions/${execution.id}`}
                    className="block"
                  >
                    <article className="group rounded-2xl border border-zinc-800 bg-zinc-950 px-6 py-5 transition hover:border-zinc-700 hover:bg-zinc-900/70">
                      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-3">
                            <h3 className="truncate text-base font-semibold text-white">
                              {execution
                                .workflow
                                ?.name ??
                                'Deleted workflow'}
                            </h3>

                            <span
                              className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium ${styles.badge}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${styles.dot}`}
                              />

                              {
                                execution.status
                              }
                            </span>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
                            <span>
                              {
                                execution
                                  ._count
                                  .steps
                              }{' '}
                              {execution
                                ._count
                                .steps ===
                              1
                                ? 'step'
                                : 'steps'}
                            </span>

                            <span>
                              Version{' '}
                              {execution
                                .workflowVersion
                                ?.version ??
                                '—'}
                            </span>

                            <span>
                              {formatDuration(
                                execution.durationMs,
                              )}
                            </span>

                            <span>
                              {formatDate(
                                execution.createdAt,
                              )}
                            </span>
                          </div>

                          {execution.error && (
                            <p className="mt-3 line-clamp-1 text-sm text-red-400">
                              {
                                execution.error
                              }
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-4">
                          <span className="font-mono text-xs text-zinc-700">
                            {execution.id}
                          </span>

                          <span className="text-sm text-zinc-600 transition group-hover:text-zinc-300">
                            Open →
                          </span>
                        </div>
                      </div>
                    </article>
                  </Link>
                );
              },
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-600">
        {label}
      </p>

      <p className="mt-3 text-3xl font-semibold tracking-tight text-white">
        {value}
      </p>
    </div>
  );
}