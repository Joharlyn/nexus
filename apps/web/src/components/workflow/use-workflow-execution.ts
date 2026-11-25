'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type UseWorkflowExecutionOptions = {
  workflowId: string;
  versionId: string;
  onUnauthorized: () => void;
};

async function getResponseError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.message === 'string') return body.message;
    if (Array.isArray(body?.message)) return body.message.join(' ');
  } catch {
    // The server may return a non-JSON error response.
  }
  return `Unable to create execution (HTTP ${response.status}).`;
}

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

    const token = localStorage.getItem('nexus_access_token');
    if (!token) {
      onUnauthorized();
      return;
    }

    submittingRef.current = true;
    setIsRunning(true);
    setExecutionError('');
    let navigationStarted = false;

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL;
      if (!apiUrl) throw new Error('The API URL is not configured.');

      let response: Response;
      try {
        response = await fetch(`${apiUrl}/executions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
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
        const message = await getResponseError(response);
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
