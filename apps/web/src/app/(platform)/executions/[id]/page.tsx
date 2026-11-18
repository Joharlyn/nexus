'use client';

import Link from 'next/link';
import {
  useEffect,
  useState,
} from 'react';
import {
  useParams,
  useRouter,
} from 'next/navigation';

type ExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED';

type StepStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCESS'
  | 'FAILED'
  | 'SKIPPED';

type ExecutionStep = {
  id: string;

  nodeId: string;
  nodeType: string;
  nodeLabel: string | null;
  sequence: number;

  status: StepStatus;

  method: string | null;
  url: string | null;
  statusCode: number | null;

  input: unknown;
  output: unknown;
  error: string | null;

  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;

  createdAt: string;
  updatedAt: string;
};

type ExecutionDetail = {
  id: string;
  status: ExecutionStatus;

  workflowId: string | null;
  workflowVersionId: string | null;
  workspaceId: string;
  triggeredById: string | null;

  definition: unknown;

  input: unknown;
  output: unknown;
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

  steps: ExecutionStep[];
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
  value: string | null,
) {
  if (!value) {
    return '—';
  }

  return new Intl.DateTimeFormat(
    undefined,
    {
      dateStyle: 'medium',
      timeStyle: 'medium',
    },
  ).format(
    new Date(value),
  );
}

function getExecutionStatusStyles(
  status: ExecutionStatus,
) {
  switch (status) {
    case 'COMPLETED':
      return {
        text:
          'text-emerald-300',
        badge:
          'border-emerald-900/60 bg-emerald-950/40 text-emerald-300',
        dot:
          'bg-emerald-400',
      };

    case 'FAILED':
      return {
        text: 'text-red-300',
        badge:
          'border-red-900/60 bg-red-950/40 text-red-300',
        dot: 'bg-red-400',
      };

    case 'RUNNING':
      return {
        text: 'text-blue-300',
        badge:
          'border-blue-900/60 bg-blue-950/40 text-blue-300',
        dot: 'bg-blue-400',
      };

    case 'PENDING':
    default:
      return {
        text: 'text-amber-300',
        badge:
          'border-amber-900/60 bg-amber-950/40 text-amber-300',
        dot: 'bg-amber-400',
      };
  }
}

function getStepStatusStyles(
  status: StepStatus,
) {
  switch (status) {
    case 'SUCCESS':
      return {
        text:
          'text-emerald-300',
        badge:
          'border-emerald-900/60 bg-emerald-950/30 text-emerald-300',
        dot:
          'bg-emerald-400',
      };

    case 'FAILED':
      return {
        text: 'text-red-300',
        badge:
          'border-red-900/60 bg-red-950/30 text-red-300',
        dot: 'bg-red-400',
      };

    case 'RUNNING':
      return {
        text: 'text-blue-300',
        badge:
          'border-blue-900/60 bg-blue-950/30 text-blue-300',
        dot: 'bg-blue-400',
      };

    case 'SKIPPED':
      return {
        text: 'text-zinc-400',
        badge:
          'border-zinc-700 bg-zinc-900 text-zinc-400',
        dot: 'bg-zinc-500',
      };

    case 'PENDING':
    default:
      return {
        text: 'text-amber-300',
        badge:
          'border-amber-900/60 bg-amber-950/30 text-amber-300',
        dot: 'bg-amber-400',
      };
  }
}

function getNodeLabel(
  step: ExecutionStep,
) {
  if (step.nodeLabel) {
    return step.nodeLabel;
  }

  switch (step.nodeType) {
    case 'start':
      return 'Start';

    case 'end':
      return 'End';

    case 'httpRequest':
      return 'HTTP Request';

    default:
      return step.nodeType;
  }
}

function getNodeTypeLabel(
  nodeType: string,
) {
  switch (nodeType) {
    case 'start':
      return 'Trigger';

    case 'httpRequest':
      return 'HTTP Request';

    case 'end':
      return 'Terminal';

    default:
      return nodeType;
  }
}

function stringifyJson(
  value: unknown,
) {
  try {
    return JSON.stringify(
      value,
      null,
      2,
    );
  } catch {
    return String(value);
  }
}

export default function ExecutionDetailPage() {
  const params =
    useParams<{
      id: string;
    }>();

  const router = useRouter();

  const [
    execution,
    setExecution,
  ] = useState<ExecutionDetail | null>(
    null,
  );

  const [
    isLoading,
    setIsLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState('');

  const executionId = params.id;

  useEffect(() => {
    async function loadExecution() {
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
            `${process.env.NEXT_PUBLIC_API_URL}/executions/${executionId}`,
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

        if (
          response.status === 404
        ) {
          setError(
            'Execution not found.',
          );

          return;
        }

        if (!response.ok) {
          throw new Error(
            'Unable to load execution.',
          );
        }

        const data:
          ExecutionDetail =
          await response.json();

        setExecution(data);
      } catch {
        setError(
          'Unable to load execution details.',
        );
      } finally {
        setIsLoading(false);
      }
    }

    void loadExecution();
  }, [
    executionId,
    router,
  ]);

  if (isLoading) {
    return (
      <div className="text-sm text-zinc-500">
        Loading execution...
      </div>
    );
  }

  if (
    error ||
    !execution
  ) {
    return (
      <div className="max-w-3xl">
        <Link
          href="/executions"
          className="text-sm text-zinc-500 transition hover:text-white"
        >
          ← Executions
        </Link>

        <div className="mt-8 rounded-2xl border border-red-900/50 bg-red-950/20 p-6 text-red-300">
          {error ||
            'Execution unavailable.'}
        </div>
      </div>
    );
  }

  const statusStyles =
    getExecutionStatusStyles(
      execution.status,
    );

  const successfulSteps =
    execution.steps.filter(
      (step) =>
        step.status ===
        'SUCCESS',
    ).length;

  const failedSteps =
    execution.steps.filter(
      (step) =>
        step.status ===
        'FAILED',
    ).length;

  return (
    <div className="max-w-6xl">
      <Link
        href="/executions"
        className="inline-block text-sm text-zinc-500 transition hover:text-white"
      >
        ← Executions
      </Link>

      <div className="mt-7 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">
              Execution
            </p>

            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${statusStyles.badge}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${statusStyles.dot}`}
              />

              {
                execution.status
              }
            </span>
          </div>

          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-white">
            {execution.workflow
              ?.name ??
              'Deleted workflow'}
          </h1>

          {execution.workflow
            ?.description && (
            <p className="mt-3 max-w-2xl text-zinc-400">
              {
                execution
                  .workflow
                  .description
              }
            </p>
          )}
        </div>

        <div className="text-left text-xs text-zinc-600 lg:text-right">
          <p>
            Version{' '}
            {execution
              .workflowVersion
              ?.version ??
              '—'}
          </p>

          <p className="mt-1">
            Schema v
            {execution
              .workflowVersion
              ?.schemaVersion ??
              '—'}
          </p>
        </div>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Duration"
          value={formatDuration(
            execution.durationMs,
          )}
        />

        <SummaryCard
          label="Steps"
          value={`${execution.steps.length}`}
        />

        <SummaryCard
          label="Successful"
          value={`${successfulSteps}`}
        />

        <SummaryCard
          label="Failed"
          value={`${failedSteps}`}
        />
      </div>

      {execution.error && (
        <div className="mt-6 rounded-2xl border border-red-900/50 bg-red-950/20 px-5 py-4">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-red-500">
            Execution error
          </p>

          <p className="mt-2 text-sm text-red-300">
            {execution.error}
          </p>
        </div>
      )}

      <section className="mt-10">
        <div className="mb-5">
          <h2 className="text-xl font-semibold text-white">
            Execution timeline
          </h2>

          <p className="mt-1 text-sm text-zinc-500">
            Step-by-step trace of this
            workflow run.
          </p>
        </div>

        <div className="space-y-4">
          {execution.steps.map(
            (step) => (
              <ExecutionStepCard
                key={step.id}
                step={step}
              />
            ),
          )}
        </div>
      </section>

      <section className="mt-10 grid gap-5 lg:grid-cols-2">
        <InfoPanel
          title="Execution timing"
        >
          <InfoRow
            label="Created"
            value={formatDate(
              execution.createdAt,
            )}
          />

          <InfoRow
            label="Started"
            value={formatDate(
              execution.startedAt,
            )}
          />

          <InfoRow
            label="Finished"
            value={formatDate(
              execution.finishedAt,
            )}
          />

          <InfoRow
            label="Duration"
            value={formatDuration(
              execution.durationMs,
            )}
          />
        </InfoPanel>

        <InfoPanel
          title="Execution metadata"
        >
          <InfoRow
            label="Execution ID"
            value={execution.id}
            mono
          />

          <InfoRow
            label="Workflow ID"
            value={
              execution.workflowId ??
              '—'
            }
            mono
          />

          <InfoRow
            label="Version ID"
            value={
              execution.workflowVersionId ??
              '—'
            }
            mono
          />

          <InfoRow
            label="Triggered by"
            value={
              execution.triggeredById ??
              '—'
            }
            mono
          />
        </InfoPanel>
      </section>

      <section className="mt-10 space-y-4">
        <h2 className="text-xl font-semibold text-white">
          Raw execution data
        </h2>

        <JsonDetails
          title="Execution output"
          value={execution.output}
        />

        <JsonDetails
          title="Workflow snapshot"
          value={execution.definition}
        />
      </section>
    </div>
  );
}

function ExecutionStepCard({
  step,
}: {
  step: ExecutionStep;
}) {
  const styles =
    getStepStatusStyles(
      step.status,
    );

  return (
    <article className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
      <div className="flex flex-col gap-5 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-black text-sm font-medium text-zinc-400">
            {step.sequence}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-600">
                {getNodeTypeLabel(
                  step.nodeType,
                )}
              </p>

              <span
                className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium ${styles.badge}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${styles.dot}`}
                />

                {step.status}
              </span>
            </div>

            <h3 className="mt-2 text-base font-semibold text-white">
              {getNodeLabel(step)}
            </h3>

            {step.url && (
              <p className="mt-2 break-all font-mono text-xs text-zinc-500">
                {step.method && (
                  <span className="mr-2 text-zinc-300">
                    {
                      step.method
                    }
                  </span>
                )}

                {step.url}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-5 text-sm">
          {step.statusCode !==
            null && (
            <div>
              <p className="text-xs text-zinc-600">
                HTTP
              </p>

              <p
                className={
                  step.statusCode >=
                    200 &&
                  step.statusCode <
                    300
                    ? 'mt-1 font-medium text-emerald-300'
                    : 'mt-1 font-medium text-red-300'
                }
              >
                {step.statusCode}
              </p>
            </div>
          )}

          <div>
            <p className="text-xs text-zinc-600">
              Duration
            </p>

            <p className="mt-1 text-zinc-300">
              {formatDuration(
                step.durationMs,
              )}
            </p>
          </div>
        </div>
      </div>

      {step.error && (
        <div className="border-t border-red-950 bg-red-950/20 px-6 py-4">
          <p className="text-sm text-red-300">
            {step.error}
          </p>
        </div>
      )}

      <div className="border-t border-zinc-900 px-6 py-4">
        <div className="grid gap-3">
          <JsonDetails
            title="Input"
            value={step.input}
          />

          <JsonDetails
            title="Output"
            value={step.output}
          />
        </div>
      </div>
    </article>
  );
}

function JsonDetails({
  title,
  value,
}: {
  title: string;
  value: unknown;
}) {
  const hasValue =
    value !== null &&
    value !== undefined;

  return (
    <details className="group rounded-xl border border-zinc-900 bg-black/40">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm text-zinc-400 transition hover:text-white">
        <div className="flex items-center justify-between gap-4">
          <span>{title}</span>

          <span className="text-xs text-zinc-700 transition group-open:rotate-90">
            →
          </span>
        </div>
      </summary>

      <div className="border-t border-zinc-900">
        {hasValue ? (
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-6 text-zinc-400">
            {stringifyJson(
              value,
            )}
          </pre>
        ) : (
          <p className="p-4 text-sm text-zinc-700">
            No data.
          </p>
        )}
      </div>
    </details>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-600">
        {label}
      </p>

      <p className="mt-3 text-2xl font-semibold tracking-tight text-white">
        {value}
      </p>
    </div>
  );
}

function InfoPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
      <h3 className="text-sm font-semibold text-white">
        {title}
      </h3>

      <div className="mt-5 space-y-4">
        {children}
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <span className="text-sm text-zinc-600">
        {label}
      </span>

      <span
        className={`break-all text-sm text-zinc-300 sm:text-right ${
          mono
            ? 'font-mono text-xs'
            : ''
        }`}
      >
        {value}
      </span>
    </div>
  );
}