'use client';

import type { WorkflowValidationStatus } from './use-workflow-validation';

export type WorkflowSaveState = 'saved' | 'unsaved' | 'saving' | 'error';

type WorkflowEditorToolbarProps = {
  saveState: WorkflowSaveState;
  readOnly: boolean;
  busy: boolean;
  lastSavedAt: Date | null;
  validationStatus: WorkflowValidationStatus;
  validationIssueCount: number;
  canRun: boolean;
  isRunning: boolean;
  onSave: () => void;
  onValidate: () => void;
  onRun: () => void;
};

export function WorkflowEditorToolbar({
  saveState,
  readOnly,
  busy,
  lastSavedAt,
  validationStatus,
  validationIssueCount,
  canRun,
  isRunning,
  onSave,
  onValidate,
  onRun,
}: WorkflowEditorToolbarProps) {
  const isSaving = saveState === 'saving';
  const isSaved = saveState === 'saved';
  const isValidating = validationStatus === 'validating';

  function getSaveLabel() {
    switch (saveState) {
      case 'saving': return 'Saving...';
      case 'unsaved': return 'Unsaved changes';
      case 'error': return 'Save failed';
      default: return 'Saved';
    }
  }

  function getSaveClassName() {
    switch (saveState) {
      case 'unsaved': return 'text-amber-400';
      case 'error': return 'text-red-400';
      case 'saving': return 'text-zinc-400';
      default: return 'text-emerald-400';
    }
  }

  function getValidationLabel() {
    switch (validationStatus) {
      case 'validating': return 'Validating...';
      case 'valid': return 'Valid';
      case 'invalid': return `${validationIssueCount} ${validationIssueCount === 1 ? 'issue' : 'issues'}`;
      case 'error': return 'Validation failed';
      default: return 'Not validated';
    }
  }

  function getValidationClassName() {
    switch (validationStatus) {
      case 'valid': return 'text-emerald-400';
      case 'invalid': return 'text-amber-400';
      case 'error': return 'text-red-400';
      default: return 'text-zinc-500';
    }
  }

  const runHint = isRunning
    ? 'Creating execution...'
    : !isSaved
      ? 'Save the workflow before running it.'
      : !canRun
        ? 'This version cannot be run right now.'
        : 'Run this workflow';

  return (
    <div className="nexus-studio-toolbar flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
      <div className="flex flex-wrap items-center gap-5" aria-live="polite">
        <div className="flex items-center gap-3">
          <span className={`text-xs font-medium ${getSaveClassName()}`}>
            {readOnly ? 'Published · read only' : getSaveLabel()}
          </span>
          {isSaved && lastSavedAt && (
            <span className="text-xs text-zinc-600">
              {lastSavedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
        </div>
        {!readOnly && <>
        <div className="h-4 w-px bg-zinc-800" />
        <span className={`text-xs font-medium ${getValidationClassName()}`}>
          {validationStatus === 'valid' && '\u2713 '}
          {validationStatus === 'invalid' && '\u26A0 '}
          {getValidationLabel()}
        </span>
        </>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && <>
        <button
          type="button"
          onClick={onValidate}
          disabled={busy || isValidating || isSaving || isRunning}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isValidating ? 'Validating...' : 'Validate'}
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={busy || isSaving || isValidating || isRunning}
          className="rounded-lg bg-cyan-200 px-4 py-2 text-xs font-semibold text-[#083344] transition hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isSaving ? 'Saving...' : saveState === 'error' ? 'Retry save' : isSaved ? 'Resave draft' : 'Save'}
        </button>
        </>}
        {readOnly && <span title={runHint} className="inline-flex">
          <button
            type="button"
            onClick={onRun}
            disabled={busy || !canRun || isRunning || isSaving || isValidating}
            aria-label={runHint}
            aria-busy={isRunning}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isRunning ? (
              <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border border-white/40 border-t-white" />
            ) : (
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3">
                <path d="M4 2.5v11L13 8 4 2.5Z" />
              </svg>
            )}
            {isRunning ? 'Starting...' : 'Run'}
          </button>
        </span>}
      </div>
    </div>
  );
}
