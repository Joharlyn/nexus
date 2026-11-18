'use client';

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
    // Keep the fallback message when the response
    // does not contain a JSON error body.
  }

  return fallback;
}

export default function WorkflowsPage() {
  const router = useRouter();

  const [workflows, setWorkflows] = useState<Workflow[]>([]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadWorkflows() {
      const token = localStorage.getItem(
        'nexus_access_token',
      );

      if (!token) {
        router.replace('/login');
        return;
      }

      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/workflows`,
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

        if (!response.ok) {
          throw new Error(
            await getResponseError(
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

    const token = localStorage.getItem(
      'nexus_access_token',
    );

    if (!token) {
      router.replace('/login');
      return;
    }

    setError('');
    setIsSubmitting(true);

    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/workflows`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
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
        localStorage.removeItem(
          'nexus_access_token',
        );

        router.replace('/login');
        return;
      }

      if (!response.ok) {
        throw new Error(
          await getResponseError(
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

  return (
    <div className="max-w-6xl">
      <div className="mb-10">
        <p className="mb-2 text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">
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

      <div className="grid gap-8 lg:grid-cols-[380px_1fr]">
        <section className="fit rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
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
              className="w-full rounded-lg bg-white px-4 py-3 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? 'Creating...'
                : 'Create workflow'}
            </button>
          </form>
        </section>

        <section>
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
                Create your first workflow using the
                form.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {workflows.map((workflow) => {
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
                    <article className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 transition hover:border-zinc-700 hover:bg-zinc-900/70">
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

                        <span className="ml-auto font-mono">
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