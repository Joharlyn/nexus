'use client';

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

  useEffect(() => {
    async function loadApis() {
      const token = localStorage.getItem('nexus_access_token');

      if (!token) {
        router.replace('/login');
        return;
      }

      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/apis`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        if (response.status === 401) {
          localStorage.removeItem('nexus_access_token');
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

    const token = localStorage.getItem('nexus_access_token');

    if (!token) {
      router.replace('/login');
      return;
    }

    setError('');
    setIsSubmitting(true);

    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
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
        localStorage.removeItem('nexus_access_token');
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
    } catch {
      setError(
        'Unable to register API. Check the provided information.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="max-w-6xl">
      <div className="mb-10">
        <p className="mb-3 text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">
          API Registry
        </p>

        <h1 className="text-4xl font-semibold tracking-tight">
          APIs
        </h1>

        <p className="mt-3 text-zinc-400">
          Register and manage external REST APIs available to
          your workspace.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[380px_1fr]">
        <section className="h-fit rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
          <h2 className="text-lg font-semibold">
            Register API
          </h2>

          <p className="mt-2 text-sm leading-6 text-zinc-500">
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
                id="name"
                value={name}
                onChange={(event) =>
                  setName(event.target.value)
                }
                required
                placeholder="JSONPlaceholder"
                className="w-full rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none placeholder:text-zinc-600 focus:border-zinc-600"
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
                id="baseUrl"
                type="url"
                value={baseUrl}
                onChange={(event) =>
                  setBaseUrl(event.target.value)
                }
                required
                placeholder="https://api.example.com"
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
                  setDescription(event.target.value)
                }
                rows={4}
                placeholder="Optional description"
                className="w-full resize-none rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none placeholder:text-zinc-600 focus:border-zinc-600"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-white px-4 py-3 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? 'Registering...'
                : 'Register API'}
            </button>
          </form>
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">
                Registered APIs
              </h2>

              <p className="mt-1 text-sm text-zinc-500">
                {apis.length}{' '}
                {apis.length === 1 ? 'API' : 'APIs'} in this
                workspace
              </p>
            </div>
          </div>

          {error && (
            <p className="mb-4 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          )}

          {isLoading ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-500">
              Loading APIs...
            </div>
          ) : apis.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center">
              <p className="text-sm text-zinc-400">
                No APIs registered yet.
              </p>

              <p className="mt-2 text-xs text-zinc-600">
                Register your first REST API using the form.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {apis.map((api) => (
                <Link
                  key={api.id}
                  href={`/apis/${api.id}`}
                  className="block"
                >
                  <article className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 transition hover:border-zinc-700 hover:bg-zinc-900/70">
                    <div className="flex items-start justify-between gap-6">
                      <div className="min-w-0">
                        <h3 className="text-lg font-semibold">
                          {api.name}
                        </h3>

                        <p className="mt-2 break-all text-sm text-zinc-400">
                          {api.baseUrl}
                        </p>
                      </div>

                      <span className="shrink-0 rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-400">
                        REST
                      </span>
                    </div>

                    {api.description && (
                      <p className="mt-5 text-sm leading-6 text-zinc-500">
                        {api.description}
                      </p>
                    )}

                    <div className="mt-5 flex items-center justify-between gap-4">
                      <p className="truncate text-xs text-zinc-700">
                        ID: {api.id}
                      </p>

                      <span className="shrink-0 text-xs text-zinc-500">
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