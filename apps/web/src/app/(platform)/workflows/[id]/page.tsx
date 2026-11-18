'use client';

import Link from 'next/link';
import {
  Edge,
  Node,
} from '@xyflow/react';
import {
  useEffect,
  useState,
} from 'react';
import {
  useParams,
  useRouter,
} from 'next/navigation';

import { WorkflowEditor } from '@/components/workflow/workflow-editor';

type WorkflowDefinition = {
  nodes: Node[];
  edges: Edge[];
};

type WorkflowVersion = {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED';
  schemaVersion: number;
  definition: WorkflowDefinition;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type Workflow = {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  versions: WorkflowVersion[];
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
    // Use fallback when no JSON body exists.
  }

  return fallback;
}

export default function WorkflowDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const workflowId = params.id;

  const [workflow, setWorkflow] =
    useState<Workflow | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  useEffect(() => {
    async function loadWorkflow() {
      const token = localStorage.getItem(
        'nexus_access_token',
      );

      if (!token) {
        router.replace('/login');
        return;
      }

      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/workflows/${workflowId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        if (response.status === 401) {
          localStorage.removeItem(
            'nexus_access_token',
          );

          router.replace('/login');
          return;
        }

        if (response.status === 404) {
          router.replace('/workflows');
          return;
        }

        if (!response.ok) {
          throw new Error(
            await getResponseError(
              response,
              'Unable to load workflow.',
            ),
          );
        }

        const data: Workflow =
          await response.json();

        setWorkflow(data);
      } catch (caughtError) {
        setError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to load workflow.',
        );
      } finally {
        setIsLoading(false);
      }
    }

    void loadWorkflow();
  }, [
    router,
    workflowId,
  ]);

  if (isLoading) {
    return (
      <div className="text-sm text-zinc-500">
        Loading workflow...
      </div>
    );
  }

  if (!workflow) {
    return (
      <div>
        {error && (
          <p className="rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
            {error}
          </p>
        )}
      </div>
    );
  }

  const currentVersion =
    workflow.versions[0];

  if (!currentVersion) {
    return (
      <div className="text-sm text-zinc-500">
        This workflow has no versions.
      </div>
    );
  }

  const definition =
    currentVersion.definition ?? {
      nodes: [],
      edges: [],
    };

  return (
    <div>
      <div className="mb-6">
        <Link
          href="/workflows"
          className="inline-block text-sm text-zinc-500 transition hover:text-white"
        >
          ← Workflows
        </Link>
      </div>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <p className="text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">
              Workflow Editor
            </p>

            <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
              {currentVersion.status ===
              'PUBLISHED'
                ? 'Published'
                : 'Draft'}
            </span>
          </div>

          <h1 className="text-3xl font-semibold tracking-tight">
            {workflow.name}
          </h1>

          {workflow.description && (
            <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-500">
              {workflow.description}
            </p>
          )}
        </div>

        <div className="text-right text-xs text-zinc-500">
          <p>
            Version {currentVersion.version}
          </p>

          <p className="mt-1">
            Schema v
            {currentVersion.schemaVersion}
          </p>
        </div>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      <WorkflowEditor
        workflowId={workflow.id}
        versionId={currentVersion.id}
        initialNodes={
          Array.isArray(definition.nodes)
            ? definition.nodes
            : []
        }
        initialEdges={
          Array.isArray(definition.edges)
            ? definition.edges
            : []
        }
      />
    </div>
  );
}