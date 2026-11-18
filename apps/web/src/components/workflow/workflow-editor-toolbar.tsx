'use client';

import type {
  WorkflowValidationStatus,
} from './use-workflow-validation';

export type WorkflowSaveState =
  | 'saved'
  | 'unsaved'
  | 'saving'
  | 'error';

type WorkflowEditorToolbarProps = {
  saveState: WorkflowSaveState;
  lastSavedAt: Date | null;

  validationStatus:
    WorkflowValidationStatus;

  validationIssueCount: number;

  onSave: () => void;
  onValidate: () => void;
};

export function WorkflowEditorToolbar({
  saveState,
  lastSavedAt,
  validationStatus,
  validationIssueCount,
  onSave,
  onValidate,
}: WorkflowEditorToolbarProps) {
  const isSaving =
    saveState === 'saving';

  const isSaved =
    saveState === 'saved';

  const isValidating =
    validationStatus ===
    'validating';

  function getSaveLabel() {
    switch (saveState) {
      case 'saving':
        return 'Saving...';

      case 'unsaved':
        return 'Unsaved changes';

      case 'error':
        return 'Save failed';

      default:
        return 'Saved';
    }
  }

  function getSaveClassName() {
    switch (saveState) {
      case 'unsaved':
        return 'text-amber-400';

      case 'error':
        return 'text-red-400';

      case 'saving':
        return 'text-zinc-400';

      default:
        return 'text-emerald-400';
    }
  }

  function getValidationLabel() {
    switch (validationStatus) {
      case 'validating':
        return 'Validating...';

      case 'valid':
        return 'Valid';

      case 'invalid':
        return `${validationIssueCount} ${
          validationIssueCount === 1
            ? 'issue'
            : 'issues'
        }`;

      case 'error':
        return 'Validation failed';

      default:
        return 'Not validated';
    }
  }

  function getValidationClassName() {
    switch (validationStatus) {
      case 'valid':
        return 'text-emerald-400';

      case 'invalid':
        return 'text-amber-400';

      case 'error':
        return 'text-red-400';

      default:
        return 'text-zinc-500';
    }
  }

  return (
    <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4 py-3">
      <div className="flex flex-wrap items-center gap-5">
        <div className="flex items-center gap-3">
          <span
            className={`text-xs font-medium ${getSaveClassName()}`}
          >
            {getSaveLabel()}
          </span>

          {isSaved &&
            lastSavedAt && (
              <span className="text-xs text-zinc-600">
                {lastSavedAt.toLocaleTimeString(
                  [],
                  {
                    hour: 'numeric',
                    minute: '2-digit',
                  },
                )}
              </span>
            )}
        </div>

        <div className="h-4 w-px bg-zinc-800" />

        <span
          className={`text-xs font-medium ${getValidationClassName()}`}
        >
          {validationStatus ===
            'valid' && '✓ '}

          {validationStatus ===
            'invalid' && '⚠ '}

          {getValidationLabel()}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onValidate}
          disabled={isValidating}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isValidating
            ? 'Validating...'
            : 'Validate'}
        </button>

        <button
          type="button"
          onClick={onSave}
          disabled={
            isSaving ||
            isSaved
          }
          className="rounded-lg bg-white px-4 py-2 text-xs font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isSaving
            ? 'Saving...'
            : saveState === 'error'
              ? 'Retry save'
              : 'Save'}
        </button>
      </div>
    </div>
  );
}