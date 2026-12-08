'use client';

import { sessionFetch } from '@/components/session-request';
import { ResourceDialog } from '@/components/resource-dialog';
import { EndpointTestPanel } from '@/components/endpoints/endpoint-test-panel';

import Link from 'next/link';
import {
  FormEvent,
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  useParams,
  useRouter,
} from 'next/navigation';

type Api = {
  id: string;
  name: string;
  baseUrl: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
};

type HttpMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE';

type ApiEndpoint = {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  description: string | null;
  apiId: string;
  requestConfig?: unknown;
  createdAt: string;
  updatedAt: string;
};

const httpMethods: HttpMethod[] = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
];

export default function ApiDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const apiId = params.id;

  const [api, setApi] = useState<Api | null>(null);
  const [endpoints, setEndpoints] = useState<ApiEndpoint[]>([]);
  const [testingEndpointId, setTestingEndpointId] = useState<string | null>(null);

  const [endpointName, setEndpointName] = useState('');
  const [endpointMethod, setEndpointMethod] =
    useState<HttpMethod>('GET');
  const [endpointPath, setEndpointPath] = useState('');
  const [endpointDescription, setEndpointDescription] =
    useState('');

  const [editingApi, setEditingApi] = useState(false);
  const [apiName, setApiName] = useState('');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [apiDescription, setApiDescription] =
    useState('');

  const [editingEndpointId, setEditingEndpointId] =
    useState<string | null>(null);
  const [editEndpointName, setEditEndpointName] =
    useState('');
  const [editEndpointMethod, setEditEndpointMethod] =
    useState<HttpMethod>('GET');
  const [editEndpointPath, setEditEndpointPath] =
    useState('');
  const [
    editEndpointDescription,
    setEditEndpointDescription,
  ] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] =
    useState(false);
  const [isSavingApi, setIsSavingApi] =
    useState(false);
  const [error, setError] = useState('');

  const handleUnauthorized = useCallback(() => {
    router.replace('/login');
  }, [router]);

  useEffect(() => {
    async function loadApiDetails() {
      try {
        const [apiResponse, endpointsResponse] =
          await Promise.all([
            sessionFetch(
              `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}`,
            ),

            sessionFetch(
              `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}/endpoints`,
            ),
          ]);

        if (
          apiResponse.status === 401 ||
          endpointsResponse.status === 401
        ) {
          handleUnauthorized();
          return;
        }

        if (apiResponse.status === 404) {
          router.replace('/apis');
          return;
        }

        if (
          !apiResponse.ok ||
          !endpointsResponse.ok
        ) {
          throw new Error(
            'Unable to load API information.',
          );
        }

        const apiData: Api =
          await apiResponse.json();

        const endpointsData: ApiEndpoint[] =
          await endpointsResponse.json();

        setApi(apiData);
        setEndpoints(endpointsData);

        setApiName(apiData.name);
        setApiBaseUrl(apiData.baseUrl);
        setApiDescription(
          apiData.description ?? '',
        );
      } catch {
        setError(
          'Unable to load API information.',
        );
      } finally {
        setIsLoading(false);
      }
    }

    void loadApiDetails();
  }, [apiId, router, handleUnauthorized]);

  async function handleCreateEndpoint(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setError('');
    setIsSubmitting(true);

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}/endpoints`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: endpointName,
            method: endpointMethod,
            path: endpointPath,
            description:
              endpointDescription || undefined,
          }),
        },
      );

      if (response.status === 401) {
        handleUnauthorized();
        return;
      }

      if (response.status === 409) {
        setError(
          'An endpoint with this method and path already exists.',
        );
        return;
      }

      if (!response.ok) {
        setError(
          'Unable to create endpoint. Check the provided information.',
        );
        return;
      }

      const createdEndpoint: ApiEndpoint =
        await response.json();

      setEndpoints((current) => [
        ...current,
        createdEndpoint,
      ]);

      setEndpointName('');
      setEndpointMethod('GET');
      setEndpointPath('');
      setEndpointDescription('');
    } catch {
      setError('Unable to create endpoint.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleUpdateApi(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (isSavingApi) return;

    setError('');
    setIsSavingApi(true);

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: apiName,
            baseUrl: apiBaseUrl,
            description: apiDescription,
          }),
        },
      );

      if (response.status === 401) {
        handleUnauthorized();
        return;
      }

      if (!response.ok) {
        setError(
          'Unable to update API. Check the provided information.',
        );
        return;
      }

      const updatedApi: Api =
        await response.json();

      setApi(updatedApi);
      setEditingApi(false);
    } catch {
      setError('Unable to update API.');
    } finally {
      setIsSavingApi(false);
    }
  }

  async function handleDeleteApi() {
    const confirmed = window.confirm(
      `Delete "${api?.name}" and all of its endpoints? This action cannot be undone.`,
    );

    if (!confirmed) {
      return;
    }

    setError('');

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}`,
        {
          method: 'DELETE',
          },
      );

      if (response.status === 401) {
        handleUnauthorized();
        return;
      }

      if (!response.ok) {
        setError('Unable to delete API.');
        return;
      }

      router.replace('/apis');
    } catch {
      setError('Unable to delete API.');
    }
  }

  function startEditingEndpoint(
    endpoint: ApiEndpoint,
  ) {
    setEditingEndpointId(endpoint.id);
    setEditEndpointName(endpoint.name);
    setEditEndpointMethod(endpoint.method);
    setEditEndpointPath(endpoint.path);
    setEditEndpointDescription(
      endpoint.description ?? '',
    );
    setError('');
  }

  function cancelEditingEndpoint() {
    setEditingEndpointId(null);
    setEditEndpointName('');
    setEditEndpointMethod('GET');
    setEditEndpointPath('');
    setEditEndpointDescription('');
  }

  async function handleUpdateEndpoint(
    endpointId: string,
  ) {

    setError('');

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}/endpoints/${endpointId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: editEndpointName,
            method: editEndpointMethod,
            path: editEndpointPath,
            description:
              editEndpointDescription,
          }),
        },
      );

      if (response.status === 401) {
        handleUnauthorized();
        return;
      }

      if (response.status === 409) {
        setError(
          'Endpoint changed or this method and path already exists. Reload before retrying.',
        );
        return;
      }

      if (!response.ok) {
        setError(
          'Unable to update endpoint. Clear incompatible saved request defaults before changing method or path.',
        );
        return;
      }

      const updatedEndpoint: ApiEndpoint =
        await response.json();

      setEndpoints((current) =>
        current.map((endpoint) =>
          endpoint.id === updatedEndpoint.id
            ? updatedEndpoint
            : endpoint,
        ),
      );

      cancelEditingEndpoint();
    } catch {
      setError('Unable to update endpoint.');
    }
  }

  async function handleDeleteEndpoint(
    endpoint: ApiEndpoint,
  ) {
    const confirmed = window.confirm(
      `Delete endpoint "${endpoint.name}"?`,
    );

    if (!confirmed) {
      return;
    }

    setError('');

    try {
      const response = await sessionFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/apis/${apiId}/endpoints/${endpoint.id}`,
        {
          method: 'DELETE',
          },
      );

      if (response.status === 401) {
        handleUnauthorized();
        return;
      }

      if (!response.ok) {
        setError(
          'Unable to delete endpoint.',
        );
        return;
      }

      setEndpoints((current) =>
        current.filter(
          (item) => item.id !== endpoint.id,
        ),
      );
    } catch {
      setError('Unable to delete endpoint.');
    }
  }

  if (isLoading) {
    return (
      <div className="text-sm text-zinc-400">
        Loading API...
      </div>
    );
  }

  if (!api || api.id !== apiId) {
    return null;
  }

  const testingEndpoint = endpoints.find(endpoint => endpoint.id === testingEndpointId && endpoint.apiId === apiId);
  if (testingEndpoint) {
    return <EndpointTestPanel key={`${apiId}:${testingEndpoint.id}:${testingEndpoint.method}:${testingEndpoint.path}:${api.baseUrl}`}
      target={testingEndpoint} baseUrl={api.baseUrl} onClose={() => setTestingEndpointId(null)}
      onSaved={(requestConfig, updatedAt) => setEndpoints(current => current.map(endpoint =>
        endpoint.id === testingEndpoint.id ? { ...endpoint, requestConfig, updatedAt } : endpoint))} />;
  }

  return (
    <div className="nexus-resource mx-auto max-w-7xl">
      <Link
        href="/apis"
        className="mb-8 inline-block text-sm text-zinc-400 transition hover:text-white"
      >
        ← Back to APIs
      </Link>

      <div className="mb-7">
        <div className="mb-3 flex items-center justify-between gap-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200">
            API Registry
          </p>

          <span className="rounded-full border border-[#354650] px-3 py-1 text-xs text-zinc-400">
            REST
          </span>
        </div>

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">
                {api.name}
              </h1>

              <p className="mt-3 break-all text-zinc-400">
                {api.baseUrl}
              </p>

              {api.description && (
                <p className="mt-4 max-w-2xl text-sm leading-6 text-zinc-400">
                  {api.description}
                </p>
              )}
            </div>

            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => { setApiName(api.name); setApiBaseUrl(api.baseUrl); setApiDescription(api.description ?? ''); setError(''); setEditingApi(true); }}
                disabled={isSubmitting || isSavingApi || editingEndpointId !== null}
                className="rounded-lg border border-[#293740] px-4 py-2 text-sm text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
              >
                Edit API
              </button>

              <button
                type="button"
                onClick={handleDeleteApi}
                className="rounded-lg border border-red-950 px-4 py-2 text-sm text-red-400 transition hover:bg-red-950/30 hover:text-red-300"
              >
                Delete API
              </button>
            </div>
          </div>
        {editingApi && (
          <ResourceDialog title="Edit API" busy={isSavingApi} onClose={() => { setEditingApi(false); setError(''); }}>
          <form
            onSubmit={handleUpdateApi}
            className="space-y-5"
          >
            {error && <p role="alert" className="rounded-lg border border-red-900/50 bg-red-950/30 p-3 text-sm text-red-300">{error}</p>}

            <div className="space-y-5">
              <div>
                <label htmlFor="edit-api-name" className="mb-2 block text-sm text-zinc-300">
                  Name
                </label>

                <input
                  id="edit-api-name" name="apiName" disabled={isSavingApi}
                  value={apiName}
                  onChange={(event) =>
                    setApiName(event.target.value)
                  }
                  required
                  className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label htmlFor="edit-api-url" className="mb-2 block text-sm text-zinc-300">
                  Base URL
                </label>

                <input
                  type="url"
                  id="edit-api-url" name="apiBaseUrl" disabled={isSavingApi}
                  value={apiBaseUrl}
                  onChange={(event) =>
                    setApiBaseUrl(
                      event.target.value,
                    )
                  }
                  required
                  className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label htmlFor="edit-api-description" className="mb-2 block text-sm text-zinc-300">
                  Description
                </label>

                <textarea
                  id="edit-api-description" name="apiDescription" disabled={isSavingApi}
                  value={apiDescription}
                  onChange={(event) =>
                    setApiDescription(
                      event.target.value,
                    )
                  }
                  rows={4}
                  className="w-full resize-none rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={isSavingApi}
                  className="rounded-lg bg-cyan-200 px-4 py-2.5 text-sm font-medium text-cyan-950 transition hover:bg-cyan-100 disabled:opacity-60"
                >
                  {isSavingApi
                    ? 'Saving...'
                    : 'Save changes'}
                </button>

                <button
                  type="button"
                  onClick={() => { setEditingApi(false); setError(''); }}
                  disabled={isSavingApi}
                  className="rounded-lg border border-[#293740] px-4 py-2.5 text-sm text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
          </ResourceDialog>
        )}
      </div>

      {error && !editingApi && (
        <div className="mb-6 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(270px,340px)_minmax(0,1fr)]">
        <section className="h-fit nexus-resource-surface rounded-xl border p-5">
          <h2 className="text-lg font-semibold">
            Add endpoint
          </h2>

          <p className="mt-2 text-sm leading-6 text-zinc-400">
            Register an operation exposed by this REST API.
          </p>

          <form
            onSubmit={handleCreateEndpoint}
            className="mt-6 space-y-5"
          >
            <div>
              <label className="mb-2 block text-sm text-zinc-300">
                Name
              </label>

              <input
                value={endpointName}
                onChange={(event) =>
                  setEndpointName(
                    event.target.value,
                  )
                }
                required
                placeholder="Get Products"
                className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none placeholder:text-zinc-400 focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm text-zinc-300">
                HTTP Method
              </label>

              <select
                value={endpointMethod}
                onChange={(event) =>
                  setEndpointMethod(
                    event.target
                      .value as HttpMethod,
                  )
                }
                className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
              >
                {httpMethods.map(
                  (httpMethod) => (
                    <option
                      key={httpMethod}
                      value={httpMethod}
                    >
                      {httpMethod}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm text-zinc-300">
                Path
              </label>

              <input
                value={endpointPath}
                onChange={(event) =>
                  setEndpointPath(
                    event.target.value,
                  )
                }
                required
                placeholder="/products"
                className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 font-mono text-sm outline-none placeholder:text-zinc-400 focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm text-zinc-300">
                Description
              </label>

              <textarea
                value={endpointDescription}
                onChange={(event) =>
                  setEndpointDescription(
                    event.target.value,
                  )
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
                ? 'Adding endpoint...'
                : 'Add endpoint'}
            </button>
          </form>
        </section>

        <section>
          <div className="mb-4">
            <h2 className="text-lg font-semibold">
              Endpoints
            </h2>

            <p className="mt-1 text-sm text-zinc-400">
              {endpoints.length}{' '}
              {endpoints.length === 1
                ? 'endpoint'
                : 'endpoints'}{' '}
              registered
            </p>
          </div>

          {endpoints.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#293740] p-10 text-center">
              <p className="text-sm text-zinc-400">
                No endpoints registered yet.
              </p>

              <p className="mt-2 text-xs text-zinc-400">
                Add the first operation exposed by this API.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {endpoints.map((endpoint) => {
                const isEditing =
                  editingEndpointId === endpoint.id;

                return (
                  <article
                    key={endpoint.id}
                    className="nexus-resource-surface rounded-xl border p-5"
                  >
                    {isEditing ? (
                      <div className="space-y-4">
                        <input
                          value={editEndpointName}
                          onChange={(event) =>
                            setEditEndpointName(
                              event.target.value,
                            )
                          }
                          className="w-full rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
                        />

                        <div className="grid gap-4 md:grid-cols-[140px_1fr]">
                          <select
                            value={
                              editEndpointMethod
                            }
                            onChange={(event) =>
                              setEditEndpointMethod(
                                event.target
                                  .value as HttpMethod,
                              )
                            }
                            className="rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
                          >
                            {httpMethods.map(
                              (httpMethod) => (
                                <option
                                  key={httpMethod}
                                  value={httpMethod}
                                >
                                  {httpMethod}
                                </option>
                              ),
                            )}
                          </select>

                          <input
                            value={editEndpointPath}
                            onChange={(event) =>
                              setEditEndpointPath(
                                event.target.value,
                              )
                            }
                            className="rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 font-mono text-sm outline-none focus:border-cyan-400"
                          />
                        </div>

                        <textarea
                          value={
                            editEndpointDescription
                          }
                          onChange={(event) =>
                            setEditEndpointDescription(
                              event.target.value,
                            )
                          }
                          rows={3}
                          className="w-full resize-none rounded-lg border border-[#293740] bg-[#101820] px-4 py-3 text-sm outline-none focus:border-cyan-400"
                        />

                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateEndpoint(
                                endpoint.id,
                              )
                            }
                            className="rounded-lg bg-cyan-200 px-4 py-2 text-sm font-medium text-cyan-950 transition hover:bg-cyan-100"
                          >
                            Save
                          </button>

                          <button
                            type="button"
                            onClick={
                              cancelEditingEndpoint
                            }
                            className="rounded-lg border border-[#293740] px-4 py-2 text-sm text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-start gap-4">
                        <span data-method={endpoint.method} className="nexus-method min-w-16 rounded-md border px-2.5 py-1 text-center font-mono text-xs">
                          {endpoint.method}
                        </span>

                        <div className="min-w-0 flex-1">
                          <h3 className="font-semibold">
                            {endpoint.name}
                          </h3>

                          <p className="mt-2 break-all font-mono text-sm text-zinc-400">
                            {endpoint.path}
                          </p>

                          {endpoint.description && (
                            <p className="mt-4 text-sm leading-6 text-zinc-400">
                              {
                                endpoint.description
                              }
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={isSubmitting || isSavingApi || editingApi || editingEndpointId !== null}
                            onClick={() => setTestingEndpointId(endpoint.id)}
                            className="rounded-lg border border-[#354650] px-3 py-2 text-xs text-zinc-200 transition hover:bg-zinc-900 disabled:opacity-50">
                            Test endpoint
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              startEditingEndpoint(
                                endpoint,
                              )
                            }
                            className="rounded-lg border border-[#293740] px-3 py-2 text-xs text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void handleDeleteEndpoint(
                                endpoint,
                              )
                            }
                            className="rounded-lg border border-red-950 px-3 py-2 text-xs text-red-400 transition hover:bg-red-950/30"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
