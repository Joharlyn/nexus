'use client';

import type {
  Edge,
  Node,
} from '@xyflow/react';

import {
  useCallback,
  useState,
} from 'react';

export type WorkflowValidationIssue = {
  code:
    | 'MISSING_START'
    | 'MISSING_END'
    | 'UNREACHABLE_NODE'
    | 'NO_PATH_TO_END'
    | 'CYCLE_DETECTED'
    | 'INVALID_CONDITIONAL_GRAPH';

  message: string;
  nodeId?: string;
};

export type WorkflowValidationStatus =
  | 'idle'
  | 'validating'
  | 'valid'
  | 'invalid'
  | 'error';

type UseWorkflowValidationOptions = {
  workflowId: string;
  versionId: string;
  nodes: Node[];
  edges: Edge[];
  onUnauthorized: () => void;
};

async function getResponseError(
  response: Response,
  fallback: string,
) {
  try {
    const body = await response.json();

    if (typeof body?.message === 'string') {
      return body.message;
    }

    if (Array.isArray(body?.message)) {
      return body.message.join(' ');
    }
  } catch {
    // Use fallback.
  }

  return fallback;
}

export function useWorkflowValidation({
  workflowId,
  versionId,
  nodes,
  edges,
  onUnauthorized,
}: UseWorkflowValidationOptions) {
  const [
    validationStatus,
    setValidationStatus,
  ] =
    useState<WorkflowValidationStatus>(
      'idle',
    );

  const [
    validationIssues,
    setValidationIssues,
  ] = useState<
    WorkflowValidationIssue[]
  >([]);

  const [
    validationError,
    setValidationError,
  ] = useState('');

  const resetValidation =
    useCallback(() => {
      setValidationStatus('idle');
      setValidationIssues([]);
      setValidationError('');
    }, []);

  const validateDefinition =
    useCallback(async () => {
      const token = localStorage.getItem(
        'nexus_access_token',
      );

      if (!token) {
        onUnauthorized();
        return;
      }

      setValidationStatus(
        'validating',
      );

      setValidationIssues([]);
      setValidationError('');

      const definition = {
        nodes: nodes.map((node) => ({
          id: node.id,
          type: node.type,
          position: node.position,
          data: node.data,
        })),

        edges: edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          type: edge.type,
          sourceHandle:
            edge.sourceHandle ?? null,
          targetHandle:
            edge.targetHandle ?? null,
        })),
      };

      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/workflows/${workflowId}/versions/${versionId}/validate`,
          {
            method: 'POST',
            headers: {
              Authorization:
                `Bearer ${token}`,
              'Content-Type':
                'application/json',
            },
            body: JSON.stringify(
              definition,
            ),
          },
        );

        if (response.status === 401) {
          onUnauthorized();
          return;
        }

        if (!response.ok) {
          throw new Error(
            await getResponseError(
              response,
              'Unable to validate workflow.',
            ),
          );
        }

        const result: {
          valid: boolean;
          issues: WorkflowValidationIssue[];
        } = await response.json();

        setValidationIssues(
          result.issues,
        );

        setValidationStatus(
          result.valid
            ? 'valid'
            : 'invalid',
        );
      } catch (caughtError) {
        setValidationStatus('error');

        setValidationError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to validate workflow.',
        );
      }
    }, [
      edges,
      nodes,
      onUnauthorized,
      versionId,
      workflowId,
    ]);

  return {
    validationStatus,
    validationIssues,
    validationError,
    validateDefinition,
    resetValidation,
  };
}