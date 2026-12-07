'use client';

import { sessionFetch } from '@/components/session-request';

import type {
  Dispatch,
  SetStateAction,
} from 'react';

import {
  useCallback,
  useRef,
  useState,
} from 'react';

import type {
  Edge,
  Node,
} from '@xyflow/react';

import type {
  WorkflowSaveState,
} from './workflow-editor-toolbar';

type UseWorkflowPersistenceOptions = {
  workflowId: string;
  versionId: string;
  initialRevision: number;
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  onUnauthorized: () => void;
  onInvalidHttpNode: (
    nodeId: string,
  ) => void;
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
    // Use fallback when the API does not return JSON.
  }

  return fallback;
}

export function useWorkflowPersistence({
  workflowId,
  versionId,
  initialRevision,
  nodes,
  edges,
  setNodes,
  setEdges,
  onUnauthorized,
  onInvalidHttpNode,
}: UseWorkflowPersistenceOptions) {
  const [saveState, setSaveState] =
    useState<WorkflowSaveState>('saved');

  const [saveError, setSaveError] =
    useState('');

  const [lastSavedAt, setLastSavedAt] =
    useState<Date | null>(null);

  const serverRevisionRef = useRef(initialRevision);
  const [serverRevision, setServerRevision] = useState(initialRevision);

  const changeRevisionRef =
    useRef(0);

  const isSavingRef =
    useRef(false);

  const markDirty = useCallback(() => {
    changeRevisionRef.current += 1;

    setSaveState((currentState) =>
      currentState === 'saving'
        ? 'saving'
        : 'unsaved',
    );

    setSaveError('');
  }, []);

  const saveDefinition =
    useCallback(async () => {
      if (
        isSavingRef.current
      ) {
        return;
      }

      const invalidHttpNode =
        nodes.find((node) => {
          if (
            node.type !==
            'httpRequest'
          ) {
            return false;
          }

          return (
            typeof node.data.apiId !==
              'string' ||
            node.data.apiId.length === 0 ||
            typeof node.data.endpointId !==
              'string' ||
            node.data.endpointId.length === 0
          );
        });

      if (invalidHttpNode) {
        onInvalidHttpNode(
          invalidHttpNode.id,
        );

        setSaveState('error');

        setSaveError(
          'Configure every HTTP Request node before saving the workflow.',
        );

        return;
      }

      const revisionAtSaveStart =
        changeRevisionRef.current;

      isSavingRef.current = true;

      setSaveState('saving');
      setSaveError('');

      const expectedRevision = serverRevisionRef.current;
      const definition = {
        expectedRevision,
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
        if (!Number.isInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > 2147483646) {
          throw new Error('Invalid workflow revision. Reload before saving.');
        }
        const response = await sessionFetch(
          `${process.env.NEXT_PUBLIC_API_URL}/workflows/${workflowId}/versions/${versionId}/definition`,
          {
            method: 'PATCH',
            headers: {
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

        if (response.status === 409) {
          throw new Error('Workflow draft changed. Reload before saving.');
        }

        if (!response.ok) {
          throw new Error(
            await getResponseError(
              response,
              'Unable to save workflow.',
            ),
          );
        }

        const savedVersion =
          await response.json();

        if (savedVersion?.id !== versionId || savedVersion.status !== 'DRAFT' ||
            savedVersion.revision !== expectedRevision + 1 ||
            !Array.isArray(savedVersion.definition?.nodes) || !Array.isArray(savedVersion.definition?.edges)) {
          throw new Error('Unable to confirm saved revision. Reload before saving.');
        }
        serverRevisionRef.current = savedVersion.revision;
        setServerRevision(savedVersion.revision);

        const hasChangedDuringSave =
          changeRevisionRef.current !==
          revisionAtSaveStart;

        /*
         * Only replace the local graph with the
         * canonical backend version if the user
         * did not make more edits while the save
         * request was in flight.
         *
         * Otherwise we would overwrite newer
         * unsaved local changes.
         */
        if (!hasChangedDuringSave) {
          if (
            savedVersion?.definition &&
            Array.isArray(
              savedVersion.definition
                .nodes,
            )
          ) {
            setNodes(
              savedVersion.definition
                .nodes,
            );
          }

          if (
            savedVersion?.definition &&
            Array.isArray(
              savedVersion.definition
                .edges,
            )
          ) {
            setEdges(
              savedVersion.definition
                .edges,
            );
          }
        }

        setLastSavedAt(
          new Date(),
        );

        setSaveState(
          hasChangedDuringSave
            ? 'unsaved'
            : 'saved',
        );
      } catch (caughtError) {
        setSaveState('error');

        setSaveError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to save workflow.',
        );
      } finally {
        isSavingRef.current = false;
      }
    }, [
      edges,
      nodes,
      onInvalidHttpNode,
      onUnauthorized,
      setEdges,
      setNodes,
      versionId,
      workflowId,
    ]);

  return {
    saveState,
    saveError,
    lastSavedAt,
    markDirty,
    saveDefinition,
    serverRevisionRef,
    serverRevision,
  };
}