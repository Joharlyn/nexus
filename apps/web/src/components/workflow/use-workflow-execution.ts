'use client';

import { sessionFetch } from '@/components/session-request';
import { getWorkflowResponseError } from '@/components/workflow/workflow-response-error';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type UseWorkflowExecutionOptions = {
  workflowId: string;
  versionId: string;
  onUnauthorized: () => void;
};

export function useWorkflowExecution({
  workflowId,
  versionId,
  onUnauthorized,
}: UseWorkflowExecutionOptions) {
  const router = useRouter();
  const [isRunning, setIsRunning] = useState(false);
  const [executionError, setExecutionError] = useState('');
  const submittingRef = useRef(false);

  const runWorkflow = useCallback(async () => {
    if (submittingRef.current) return;

    submittingRef.current = true;
    setIsRunning(true);
    setExecutionError('');
    let navigationStarted = false;

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL;
      if (!apiUrl) throw new Error('The API URL is not configured.');

      let response: Response;
      try {
        response = await sessionFetch(`${apiUrl}/executions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ workflowId, versionId }),
        });
      } catch {
        throw new Error(
          'The execution request could not be confirmed. Check Executions before trying again.',
        );
      }

      if (response.status === 401) {
        onUnauthorized();
        return;
      }

      if (!response.ok) {
        const message = await getWorkflowResponseError(
          response,
          `Unable to create execution (HTTP ${response.status}).`,
        );
        throw new Error(
          response.status >= 500
            ? `${message} Check Executions before trying again.`
            : message,
        );
      }

      // A successful POST may already have queued the job even if its body
      // cannot be read. Never automatically retry a non-idempotent POST.
      let executionId: unknown;
      try {
        const execution = await response.json();
        executionId = execution?.id;
      } catch {
        throw new Error(
          'The execution was accepted, but its ID could not be read. Check Executions before trying again.',
        );
      }

      if (typeof executionId !== 'string' || !executionId.trim()) {
        throw new Error(
          'The execution was accepted without a valid ID. Check Executions before trying again.',
        );
      }

      router.push(`/executions/${encodeURIComponent(executionId)}`);
      navigationStarted = true;
    } catch (error) {
      setExecutionError(
        error instanceof Error ? error.message : 'Unable to create execution.',
      );
    } finally {
      // Keep the editor locked until it unmounts on successful navigation.
      if (!navigationStarted) {
        submittingRef.current = false;
        setIsRunning(false);
      }
    }
  }, [onUnauthorized, router, versionId, workflowId]);

  return { isRunning, executionError, runWorkflow };
}
