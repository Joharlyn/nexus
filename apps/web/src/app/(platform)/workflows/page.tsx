'use client';

import { sessionFetch } from '@/components/session-request';
import { getWorkflowResponseError } from '@/components/workflow/workflow-response-error';

import Link from 'next/link';
import {
  FormEvent,
  useEffect,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';

type WorkflowVersionSummary = {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED';
  schemaVersion: number;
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
  versions: WorkflowVersionSummary[];
  _count?: {
    versions: number;
  };
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

export default function WorkflowsPage() {
  const router = useRouter();

  const [workflows, setWorkflows] = useState<Workflow[]>([]);

  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadWorkflows() {
      try {
        const response = await sessionFetch(
          `${process.env.NEXT_PUBLIC_API_URL}/workflows`,
        );

        if (response.status === 401) {

          router.replace('/login');
          return;
        }

        if (!response.ok) {
          throw new Error(
            await getWorkflowResponseError(
              response,
              'Unable to load workflows.',
            ),
          );
        }

        const data: Workflow[] =
          await response.json();

        setWorkflows(data);
      } catch (caughtError) {
        setError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to load workflows.',
        );
      } finally {
        setIsLoading(false);
      }
    }

    void loadWorkflows();
  }, [router]);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setError('');
    setIsSubmitting(true);

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/workflows`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name,
            description:
              description.trim() || undefined,
          }),
        },
      );

      if (response.status === 401) {

        router.replace('/login');
        return;
      }

      if (!response.ok) {
        throw new Error(
          await getWorkflowResponseError(
            response,
            'Unable to create workflow.',
          ),
        );
      }

      const createdWorkflow: Workflow =
        await response.json();

      setWorkflows((currentWorkflows) => [
        {
          ...createdWorkflow,
          _count: {
            versions:
              createdWorkflow.versions.length,
          },
        },
        ...currentWorkflows,
      ]);

      setName('');
      setDescription('');
      setCreateOpen(false);
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : 'Unable to create workflow.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const query = search.trim().toLowerCase();
  const visibleWorkflows = workflows.filter(workflow => `${workflow.name} ${workflow.description ?? ''}`.toLowerCase().includes(query));

  return (
    <div className="nexus-resource mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200">
          Orchestration
        </p>

        <h1 className="text-4xl font-semibold tracking-tight">
          Workflows
        </h1>

        <p className="mt-3 max-w-2xl text-zinc-400">
          Design and manage integration workflows
          that connect APIs, transform data and
          coordinate automated processes.
        </p>
        </div>
        <button type="button" aria-expanded={createOpen} aria-controls="create-workflow-form" disabled={isSubmitting} onClick={() => setCreateOpen(open => !open)} className="rounded-lg bg-cyan-200 px-4 py-2.5 text-sm font-semibold text-[#083344] hover:bg-cyan-100 disabled:opacity-50">{createOpen ? 'Close form' : '+ Create workflow'}</button>
      </div>
      <label className="mb-5 flex flex-wrap items-center gap-3 text-sm text-zinc-400"><span>Search workflows</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or description" className="min-w-0 rounded-lg border border-[#354650] bg-[#101820] px-3 py-2 text-sm" /></label>
      <div className={`grid gap-5 ${createOpen ? 'xl:grid-cols-[340px_minmax(0,1fr)]' : ''}`}>
        {createOpen && <section id="create-workflow-form" className="nexus-resource-surface h-fit rounded-xl border p-5">
          <h2 className="text-lg font-semibold">
            Create workflow
          </h2>

          <p className="mt-2 text-sm leading-6 text-zinc-500">
            Create a new workflow and start with an
            empty draft that can later be designed
            visually.
          </p>

          <form
            onSubmit={handleSubmit}
            className="mt-6 space-y-5"
          >
            <div>
              <label
                htmlFor="name"
                className="mb-2 block text-sm text-zinc-300"
              >
                Name
              </label>

              <input
                id="name"
                value={name}
                onChange={(event) =>
                  setName(event.target.value)
                }
                required
                minLength={2}
                maxLength={120}
                placeholder="Order Processing"
                className="w-full rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none placeholder:text-zinc-600 focus:border-zinc-600"
              />
            </div>

            <div>
              <label
                htmlFor="description"
                className="mb-2 block text-sm text-zinc-300"
              >
                Description
              </label>

              <textarea
                id="description"
                value={description}
                onChange={(event) =>
                  setDescription(
                    event.target.value,
                  )
                }
                rows={4}
                maxLength={500}
                placeholder="Optional description"
                className="w-full resize-none rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none placeholder:text-zinc-600 focus:border-zinc-600"
              />
            </div>

            <button
              type="submit"
              disabled={
                isSubmitting ||
                name.trim().length < 2
              }
              className="w-full rounded-lg bg-cyan-200 px-4 py-3 text-sm font-semibold text-[#083344] transition hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? 'Creating...'
                : 'Create workflow'}
            </button>
          </form>
        </section>}

        <section className="min-w-0">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">
                Your workflows
              </h2>

              {!isLoading && (
                <p className="mt-1 text-sm text-zinc-500">
                  {workflows.length}{' '}
                  {workflows.length === 1
                    ? 'workflow'
                    : 'workflows'}{' '}
                  in this workspace
                </p>
              )}
            </div>
          </div>

          {error && (
            <p className="mb-4 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          )}

          {isLoading ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-500">
              Loading workflows...
            </div>
          ) : workflows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center">
              <p className="text-sm text-zinc-400">
                No workflows created yet.
              </p>

              <p className="mt-2 text-xs text-zinc-600">
                Select Create workflow to get started.
              </p>
            </div>
          ) : visibleWorkflows.length === 0 ? (
            <p className="rounded-xl border border-[#293740] p-6 text-sm text-zinc-400">No workflows match your search.</p>
          ) : (
            <div className="grid gap-3">
              {visibleWorkflows.map((workflow) => {
                const latestVersion =
                  workflow.versions[0];

                const versionCount =
                  workflow._count?.versions ??
                  workflow.versions.length;

                return (
                  <Link
                    key={workflow.id}
                    href={`/workflows/${workflow.id}`}
                    className="block"
                  >
                    <article className="nexus-resource-surface rounded-xl border p-5 transition hover:border-[#4a6975]">
                      <div className="flex items-start justify-between gap-6">
                        <div className="min-w-0">
                          <h3 className="text-lg font-semibold">
                            {workflow.name}
                          </h3>

                          {workflow.description && (
                            <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-500">
                              {
                                workflow.description
                              }
                            </p>
                          )}
                        </div>

                        {latestVersion && (
                          <span
                            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                              latestVersion.status ===
                              'PUBLISHED'
                                ? 'border-emerald-900 bg-emerald-950/40 text-emerald-300'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                            }`}
                          >
                            {latestVersion.status ===
                            'PUBLISHED'
                              ? 'Published'
                              : 'Draft'}
                          </span>
                        )}
                      </div>

                      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-zinc-900 pt-4 text-xs text-zinc-600">
                        {latestVersion && (
                          <span>
                            Version{' '}
                            {
                              latestVersion.version
                            }
                          </span>
                        )}

                        <span>
                          {versionCount}{' '}
                          {versionCount === 1
                            ? 'version'
                            : 'versions'}
                        </span>

                        <span>
                          Updated{' '}
                          {formatDate(
                            workflow.updatedAt,
                          )}
                        </span>

                        <span className="ml-auto min-w-0 break-all font-mono text-zinc-400">
                          {workflow.id}
                        </span>
                      </div>
                    </article>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}