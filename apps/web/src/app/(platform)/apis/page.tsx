'use client';

import { sessionFetch } from '@/components/session-request';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Api = {
  id: string;
  name: string;
  baseUrl: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
};

export default function ApisPage() {
  const router = useRouter();

  const [apis, setApis] = useState<Api[]>([]);
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [description, setDescription] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    async function loadApis() {
      try {
        const response = await sessionFetch(
          `${process.env.NEXT_PUBLIC_API_URL}/apis`,
        );

        if (response.status === 401) {
          router.replace('/login');
          return;
        }

        if (!response.ok) {
          throw new Error('Unable to load APIs');
        }

        const data: Api[] = await response.json();

        setApis(data);
      } catch {
        setError('Unable to load registered APIs.');
      } finally {
        setIsLoading(false);
      }
    }

    void loadApis();
  }, [router]);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setError('');
    setIsSubmitting(true);

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name,
            baseUrl,
            description: description || undefined,
          }),
        },
      );

      if (response.status === 401) {
        router.replace('/login');
        return;
      }

      if (!response.ok) {
        throw new Error('Unable to register API');
      }

      const createdApi: Api = await response.json();

      setApis((currentApis) => [
        createdApi,
        ...currentApis,
      ]);

      setName('');
      setBaseUrl('');
      setDescription('');
      setCreateOpen(false);
      setSearch('');
    } catch {
      setError(
        'Unable to register API. Check the provided information.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const query = search.trim().toLowerCase();
  const visible = apis.filter(api => [api.name, api.baseUrl, api.description ?? ''].some(value => value.toLowerCase().includes(query)));

  return (
    <div className="nexus-resource mx-auto max-w-7xl">
      <div className="mb-7">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200">
          API Registry
        </p>

        <h1 className="text-3xl font-semibold tracking-tight">
          APIs
        </h1>

        <p className="mt-3 text-zinc-400">
          Register and manage external REST APIs available to
          your workspace.
        </p>
      </div>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-0 items-center gap-3 text-sm text-zinc-400"><span>Search APIs</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or URL" className="min-w-0 rounded-lg border border-[#354650] bg-[#101820] px-3 py-2 text-sm" /></label>
        <button type="button" aria-expanded={createOpen} aria-controls="register-api-form" disabled={isSubmitting || isLoading} onClick={() => setCreateOpen(value => !value)} className="rounded-lg bg-cyan-200 px-4 py-2.5 text-sm font-semibold text-cyan-950 hover:bg-cyan-100 disabled:opacity-50">{createOpen ? 'Close form' : '+ Register API'}</button>
      </div>
      <div className={createOpen ? "grid gap-5 lg:grid-cols-[minmax(270px,340px)_minmax(0,1fr)]" : "space-y-5"}>
        {createOpen && <section id="register-api-form" className="h-fit nexus-resource-surface rounded-xl border p-5">
          <h2 className="text-lg font-semibold">
            Register API
          </h2>

          <p className="mt-2 text-sm leading-6 text-zinc-400">
            Add a REST API that can later be used inside Nexus
            workflows.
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
                id="name" name="name"
                value={name}
                onChange={(event) =>
                  setName(event.target.value)
                }
                required
                placeholder="JSONPlaceholder"
                className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none placeholder:text-zinc-400 focus:border-cyan-400"
              />
            </div>

            <div>
              <label
                htmlFor="baseUrl"
                className="mb-2 block text-sm text-zinc-300"
              >
                Base URL
              </label>

              <input
                id="baseUrl" name="baseUrl"
                type="url"
                value={baseUrl}
                onChange={(event) =>
                  setBaseUrl(event.target.value)
                }
                required
                placeholder="https://api.example.com"
                className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none placeholder:text-zinc-400 focus:border-cyan-400"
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
                id="description" name="description"
                value={description}
                onChange={(event) =>
                  setDescription(event.target.value)
                }
                rows={4}
                placeholder="Optional description"
                className="w-full resize-none rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none placeholder:text-zinc-400 focus:border-cyan-400"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-cyan-200 px-4 py-3 text-sm font-medium text-cyan-950 transition hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? 'Registering...'
                : 'Register API'}
            </button>
          </form>
        </section>}

        <section className="min-w-0">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">
                Registered APIs
              </h2>

              <p className="mt-1 text-sm text-zinc-400">
                {apis.length}{' '}
                {apis.length === 1 ? 'API' : 'APIs'} in this
                workspace
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="mb-4 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          )}

          {isLoading ? (
            <div className="nexus-resource-surface rounded-xl border p-5 text-sm text-zinc-400">
              Loading APIs...
            </div>
          ) : apis.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#293740] p-10 text-center">
              <p className="text-sm text-zinc-400">
                No APIs registered yet.
              </p>

              <p className="mt-2 text-xs text-zinc-400">
                Select Register API to add your first REST service.
              </p>
            </div>
          ) : visible.length === 0 ? (
            <p className="rounded-xl border border-[#293740] p-6 text-sm text-zinc-400">No APIs match your search.</p>
          ) : (
            <div className={createOpen ? "space-y-3" : "grid gap-4 xl:grid-cols-2"}>
              {visible.map((api) => (
                <Link
                  key={api.id}
                  href={`/apis/${api.id}`}
                  className="block"
                >
                  <article className="nexus-resource-surface rounded-xl border p-5 transition hover:border-[#354650] hover:bg-zinc-900/70">
                    <div className="flex items-start justify-between gap-6">
                      <div className="min-w-0">
                        <h3 className="text-lg font-semibold">
                          {api.name}
                        </h3>

                        <p className="mt-2 break-all text-sm text-zinc-400">
                          {api.baseUrl}
                        </p>
                      </div>

                      <span className="shrink-0 rounded-full border border-[#354650] px-3 py-1 text-xs text-zinc-400">
                        REST
                      </span>
                    </div>

                    {api.description && (
                      <p className="mt-5 text-sm leading-6 text-zinc-400">
                        {api.description}
                      </p>
                    )}

                    <div className="mt-5 flex items-center justify-between gap-4">
                      <p className="truncate text-xs text-zinc-400">
                        ID: {api.id}
                      </p>

                      <span className="shrink-0 text-xs text-zinc-400">
                        Open API →
                      </span>
                    </div>
                  </article>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}