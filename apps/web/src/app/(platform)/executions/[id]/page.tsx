'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useExecutionPolling } from '../../../../components/execution/use-execution-polling';
import { branchTargets, getSkipExplanation, readConditionDecision, summarizeControlFlow } from '../../../../components/execution/condition-observability';
import { readRetryHistory, summarizeRetryHistory, retryAttemptLabel, retryStopLabel } from '../../../../components/execution/retry-observability';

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
  retryAttempts?: unknown;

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

    case 'condition':
      return 'Condition';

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

    case 'condition':
      return 'Condition';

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

function getNextDelay(execution: ExecutionDetail): number | null {
  return execution.status === 'PENDING' || execution.status === 'RUNNING' ? 1000 : null;
}

export default function ExecutionDetailPage() {
  const params =
    useParams<{
      id: string;
    }>();

  const executionId = params.id;
  const { data: execution, isLoading, error, refreshError } = useExecutionPolling<ExecutionDetail>({
    endpoint: `/executions/${encodeURIComponent(executionId)}`,
    getNextDelay,
    errorMessage: 'Unable to load execution details.',
  });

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

  const controlFlow = summarizeControlFlow(execution.steps);
  const retrySummary = summarizeRetryHistory(execution.steps);
  const hasConditions = execution.steps.some(step => step.nodeType === 'condition');

  return (
    <div className="nexus-executions mx-auto w-full max-w-[1440px]">
      {(refreshError || execution.status === 'PENDING' || execution.status === 'RUNNING') && (
        <div role="status" className={`mb-4 rounded-xl border px-4 py-3 text-sm ${refreshError ? 'border-amber-900/50 bg-amber-950/20 text-amber-300' : 'border-blue-900/50 bg-blue-950/20 text-blue-300'}`}>
          {refreshError || (execution.status === 'PENDING' ? 'Waiting for worker. Updating automatically...' : 'Execution in progress. Updating automatically...')}
        </div>
      )}
      <Link
        href="/executions"
        className="inline-block text-sm text-zinc-500 transition hover:text-white"
      >
        ← Executions
      </Link>

      <div className="mt-7 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200">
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

          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white">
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

        <div className="text-left text-xs text-zinc-400 lg:text-right">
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

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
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
        <SummaryCard label="Skipped" value={`${controlFlow.skippedCount}`} />
      </div>

      {hasConditions && (
        <section className="mt-6 nexus-execution-panel rounded-xl border p-5">
          <h2 className="text-sm font-semibold text-amber-300">Control flow</h2>
          <p className="mt-2 text-sm text-zinc-400">{controlFlow.trueCount + controlFlow.falseCount} recorded decisions · {controlFlow.trueCount} TRUE · {controlFlow.falseCount} FALSE · {controlFlow.branchSkippedCount} skipped by branch selection</p>
          <p className="mt-2 text-xs text-zinc-500">A FALSE decision is successful evaluation, not a failed step. Counts update as the execution progresses.</p>
        </section>
      )}

      {(retrySummary.recordedSteps > 0 || retrySummary.invalidSteps > 0) && (
        <section className="mt-6 nexus-execution-panel rounded-xl border p-5">
          <h2 className="text-sm font-semibold text-cyan-300">HTTP attempts & retries</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <SummaryCard label="Recorded attempts" value={`${retrySummary.attempts}`} />
            <SummaryCard label="Recorded retries" value={`${retrySummary.retries}`} />
            <SummaryCard label="Recovered steps" value={`${retrySummary.recoveredSteps}`} />
          </div>
          <p className="mt-3 text-xs text-zinc-500">Completed, persisted HTTP attempts only. Scheduled retries are not counted until recorded. Historical executions may lack attempt records.</p>
          {retrySummary.invalidSteps > 0 && <p className="mt-2 text-xs text-amber-300">{retrySummary.invalidSteps} malformed attempt histories excluded from totals.</p>}
        </section>
      )}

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

      <section className="mt-7">
        <div className="mb-5">
          <h2 className="text-xl font-semibold text-white">
            Execution timeline
          </h2>

          <p className="mt-1 text-sm text-zinc-500">
            Step-by-step trace of this
            workflow run.
          </p>
        </div>

        <div className="nexus-execution-timeline space-y-3">
          {execution.steps.map(
            (step) => (
              <ExecutionStepCard
                key={step.id}
                step={step}
                execution={execution}
              />
            ),
          )}
        </div>
      </section>

      <section className="mt-7 grid gap-5 lg:grid-cols-2">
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

      <section className="mt-7 space-y-4">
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
  execution,
}: {
  step: ExecutionStep;
  execution: ExecutionDetail;
}) {
  const decision = readConditionDecision(step);
  const skipExplanation = getSkipExplanation(step, execution.status);
  const selectedTargets = decision ? branchTargets(execution.definition, execution.steps, step.nodeId, decision.branch) : [];
  const inactiveTargets = decision ? branchTargets(execution.definition, execution.steps, step.nodeId, decision.branch === 'true' ? 'false' : 'true') : [];
  const styles =
    getStepStatusStyles(
      step.status,
    );

  return (
    <article className="overflow-hidden nexus-execution-panel rounded-xl border">
      <div className="flex flex-col gap-5 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#293740] bg-black text-sm font-medium text-zinc-400">
            {step.sequence}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-400">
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
              <p className="mt-2 break-all font-mono text-xs text-zinc-400">
                {step.status === 'SKIPPED' && <span className="mr-2 text-zinc-400">Configured request (not sent):</span>}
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
              <p className="text-xs text-zinc-400">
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
            <p className="text-xs text-zinc-400">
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

      {decision && (
        <div className="border-t border-[#293740] bg-amber-950/10 px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-medium text-zinc-200">Condition evaluated</p>
            <span className={`rounded-md border px-2 py-1 text-xs font-semibold ${decision.result ? 'border-emerald-900 text-emerald-300' : 'border-rose-900 text-rose-300'}`}>{decision.branch.toUpperCase()}</span>
            <span className="text-xs text-zinc-400">{decision.operatorLabel}</span>
          </div>
          <p className="mt-2 break-all text-sm text-zinc-300">Selected output: {decision.branch.toUpperCase()}{selectedTargets.length > 0 ? ` → ${selectedTargets.join(', ')}` : ''}</p>
          <p className="mt-1 break-all text-xs text-zinc-500">Inactive output: {decision.result ? 'FALSE' : 'TRUE'}{inactiveTargets.length > 0 ? ` → ${inactiveTargets.join(', ')}` : ''}. A target may still run through another active connection.</p>
        </div>
      )}
      {step.nodeType === 'condition' && step.status === 'SUCCESS' && !decision && (
        <p className="border-t border-[#293740] px-6 py-4 text-sm text-zinc-400">No valid recorded decision available.</p>
      )}
      {skipExplanation && (
        <p className="border-t border-[#293740] bg-zinc-900/30 px-6 py-4 text-sm text-zinc-400">{skipExplanation}</p>
      )}

      <RetryHistoryPanel step={step} executionStatus={execution.status} />

      {step.error && (
        <div className="border-t border-red-950 bg-red-950/20 px-6 py-4">
          <p className="text-sm text-red-300">
            {step.error}
          </p>
        </div>
      )}

      <div className="border-t border-[#293740] px-6 py-4">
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

function RetryHistoryPanel({ step, executionStatus }: { step: ExecutionStep; executionStatus: ExecutionStatus }) {
  const history = readRetryHistory(step);
  if (history.kind === 'not_applicable') return null;
  if (history.kind === 'invalid') return <p className="border-t border-[#293740] px-6 py-4 text-xs text-amber-300">Attempt history is invalid and cannot be displayed reliably.</p>;
  if (history.kind !== 'recorded') return (
    <p className="border-t border-[#293740] px-6 py-3 text-xs text-zinc-500">
      {step.status === 'RUNNING' ? 'No completed HTTP attempt recorded yet.' : 'No HTTP attempt records available. This may be a historical execution or a failure before an attempt was recorded.'}
    </p>
  );
  const running = step.status === 'RUNNING' && executionStatus === 'RUNNING';
  return (
    <section className="space-y-3 border-t border-[#293740] px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-zinc-200">HTTP attempt history</h4>
        <p className="text-xs text-zinc-400">{history.attempts.length} recorded · {history.attempts.length - 1} retries{history.recovered && <span className="ml-2 text-emerald-300">Recovered after retry</span>}</p>
      </div>
      <ol className="space-y-2">
        {history.attempts.map(attempt => (
          <li key={attempt.attempt} className="rounded-lg border border-[#293740] bg-zinc-900/30 p-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-medium text-zinc-200">Attempt {attempt.attempt}</span>
              <span className={attempt.outcome === 'success' ? 'text-emerald-300' : 'text-red-300'}>{retryAttemptLabel(attempt)}</span>
              <span className="ml-auto text-xs text-zinc-400">{formatDuration(attempt.durationMs)}</span>
            </div>
            {attempt.outcome === 'failure' && <div className="mt-2 space-y-1 text-xs text-zinc-400">
              <p>{attempt.classification.retryable ? 'Recoverable failure' : 'Non-recoverable failure'}</p>
              {attempt.retryAfterMs !== undefined && <p>Server Retry-After: {attempt.retryAfterMs.toLocaleString('en-US')} ms</p>}
              {attempt.nextDelayMs !== undefined && <p className="text-amber-300">Scheduled next retry delay: {attempt.nextDelayMs.toLocaleString('en-US')} ms</p>}
              {attempt.stopReason && <p>Stop reason: {retryStopLabel(attempt.stopReason)}</p>}
            </div>}
            {attempt.outcome === 'success' && <p className="mt-2 text-xs text-zinc-400">Stop reason: {retryStopLabel(attempt.stopReason)}</p>}
          </li>
        ))}
      </ol>
      {history.pendingRetry && <p className="text-xs text-amber-300">{running ? 'Another attempt was scheduled; its result has not been recorded yet.' : 'A further retry was scheduled, but no completed attempt was recorded before the step stopped.'}</p>}
      <p className="text-xs text-zinc-500">Attempt outcomes are separate from the final step status. Delays are scheduled waits, not measured durations.</p>
    </section>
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
    <details className="group rounded-lg border border-[#293740] bg-[#0d151c]">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm text-zinc-400 transition hover:text-white">
        <div className="flex items-center justify-between gap-4">
          <span>{title}</span>

          <span className="text-xs text-zinc-400 transition group-open:rotate-90">
            →
          </span>
        </div>
      </summary>

      <div className="border-t border-[#293740]">
        {hasValue ? (
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-6 text-cyan-100/90">
            {stringifyJson(
              value,
            )}
          </pre>
        ) : (
          <p className="p-4 text-sm text-zinc-400">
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
    <div className="nexus-execution-panel rounded-xl border p-5">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-400">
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
    <div className="nexus-execution-panel rounded-xl border p-6">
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
      <span className="text-sm text-zinc-400">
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
