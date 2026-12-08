'use client';

import { sessionFetch } from '@/components/session-request';

import Link from 'next/link';
import {
  Edge,
  Node,
} from '@xyflow/react';
import {
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  useParams,
  useRouter,
} from 'next/navigation';

import { selectWorkflowVersion } from '@/components/workflow/workflow-version-client';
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
  revision: number;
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

export default function WorkflowDetailsPage() {
  const params = useParams<{ id: string }>();
  return <WorkflowDetails key={params.id} workflowId={params.id} />;
}

function WorkflowDetails({ workflowId }: { workflowId: string }) {
  const router = useRouter();

  const [workflow, setWorkflow] =
    useState<Workflow | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const [selection, setSelection] = useState<{ id?: string; generation: number }>({ generation: 0 });
  const reloadVersion = useCallback((id?: string) => {
    setIsLoading(true);
    setError('');
    setSelection(previous => ({ id, generation: previous.generation + 1 }));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadWorkflow() {
      try {
        const response = await sessionFetch(
          `${process.env.NEXT_PUBLIC_API_URL}/workflows/${encodeURIComponent(workflowId)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace('/login'); return; }
        if (response.status === 404) { router.replace('/workflows'); return; }
        if (!response.ok) throw new Error('Unable to load workflow.');
        const data: Workflow = await response.json();
        if (controller.signal.aborted) return;
        if (data.id !== workflowId || !Array.isArray(data.versions)) throw new Error('Invalid workflow response.');
        const selected = selectWorkflowVersion(data.versions, selection.id);
        if (selected && (!Array.isArray(selected.definition?.nodes) || !Array.isArray(selected.definition?.edges))) {
          throw new Error('Invalid workflow definition.');
        }
        setWorkflow(data);
      } catch (caughtError) {
        if (controller.signal.aborted) return;
        setWorkflow(null);
        setError(caughtError instanceof Error ? caughtError.message : 'Unable to load workflow.');
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void loadWorkflow();
    return () => controller.abort();
  }, [router, workflowId, selection]);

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
        <button type="button" onClick={() => reloadVersion()} className="mb-3 text-sm underline">Reload workflow</button>
        {error && (
          <p className="rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
            {error}
          </p>
        )}
      </div>
    );
  }

  const currentVersion =
    selectWorkflowVersion(workflow.versions, selection.id);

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
    <div className="min-w-0">
      <div className="mb-3">
        <Link
          href="/workflows"
          className="inline-block text-sm text-zinc-500 transition hover:text-white"
        >
          ← Workflows
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200">
              Workflow Studio
            </p>

            <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
              {currentVersion.status ===
              'PUBLISHED'
                ? 'Published'
                : 'Draft'}
            </span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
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
        key={`${workflow.id}:${currentVersion.id}:${selection.generation}`}
        version={currentVersion}
        versions={workflow.versions}
        onReloadVersion={reloadVersion}
        initialRevision={currentVersion.revision}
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