'use client';

import type {
  WorkflowValidationIssue,
  WorkflowValidationStatus,
} from './use-workflow-validation';

type WorkflowValidationPanelProps = {
  status: WorkflowValidationStatus;
  issues: WorkflowValidationIssue[];
  error: string;

  onSelectNode: (
    nodeId: string,
  ) => void;
};

export function WorkflowValidationPanel({
  status,
  issues,
  error,
  onSelectNode,
}: WorkflowValidationPanelProps) {
  if (
    status === 'idle' ||
    status === 'validating'
  ) {
    return null;
  }

  if (status === 'valid') {
    return (
      <div className="mt-3 rounded-xl border border-emerald-900/50 bg-emerald-950/20 px-4 py-3">
        <p className="text-sm font-medium text-emerald-300">
          ✓ Workflow is valid
        </p>

        <p className="mt-1 text-xs text-emerald-500">
          The graph is structurally ready
          for execution.
        </p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="mt-3 rounded-xl border border-red-900/50 bg-red-950/20 px-4 py-3">
        <p className="text-sm font-medium text-red-300">
          Validation failed
        </p>

        <p className="mt-1 text-xs leading-5 text-red-400">
          {error}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-amber-900/50 bg-amber-950/20">
      <div className="border-b border-amber-900/30 px-4 py-3">
        <p className="text-sm font-medium text-amber-300">
          Workflow has{' '}
          {issues.length}{' '}
          {issues.length === 1
            ? 'issue'
            : 'issues'}
        </p>

        <p className="mt-1 text-xs text-amber-500">
          Resolve these before execution.
        </p>
      </div>

      <div className="divide-y divide-amber-900/20">
        {issues.map(
          (issue, index) => (
            <button
              key={`${issue.code}-${issue.nodeId ?? 'workflow'}-${index}`}
              type="button"
              disabled={!issue.nodeId}
              onClick={() => {
                if (issue.nodeId) {
                  onSelectNode(
                    issue.nodeId,
                  );
                }
              }}
              className="block w-full px-4 py-3 text-left transition enabled:hover:bg-amber-950/30 disabled:cursor-default"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-amber-300">
                    {issue.code}
                  </p>

                  <p className="mt-1 text-xs leading-5 text-zinc-400">
                    {issue.message}
                  </p>
                </div>

                {issue.nodeId && (
                  <span className="shrink-0 text-xs text-zinc-600">
                    Select node →
                  </span>
                )}
              </div>
            </button>
          ),
        )}
      </div>
    </div>
  );
}