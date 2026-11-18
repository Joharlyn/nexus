'use client';

import {
  useCallback,
  useEffect,
  useState,
} from 'react';

import type {
  ApiEndpointSummary,
  ApiSummary,
} from './workflow-inspector';

type UseWorkflowRegistryOptions = {
  selectedApiId: string;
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
    // Use fallback when the API does not return JSON.
  }

  return fallback;
}

export function useWorkflowRegistry({
  selectedApiId,
  onUnauthorized,
}: UseWorkflowRegistryOptions) {
  const [apis, setApis] =
    useState<ApiSummary[]>([]);

  const [endpoints, setEndpoints] =
    useState<ApiEndpointSummary[]>([]);

  const [
    isLoadingApis,
    setIsLoadingApis,
  ] = useState(true);

  const [
    isLoadingEndpoints,
    setIsLoadingEndpoints,
  ] = useState(false);

  const [
    registryError,
    setRegistryError,
  ] = useState('');

  const clearEndpoints =
    useCallback(() => {
      setEndpoints([]);
    }, []);

  useEffect(() => {
    async function loadApis() {
      const token = localStorage.getItem(
        'nexus_access_token',
      );

      if (!token) {
        onUnauthorized();
        return;
      }

      setIsLoadingApis(true);
      setRegistryError('');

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
          onUnauthorized();
          return;
        }

        if (!response.ok) {
          throw new Error(
            await getResponseError(
              response,
              'Unable to load APIs.',
            ),
          );
        }

        const data: ApiSummary[] =
          await response.json();

        setApis(data);
      } catch (caughtError) {
        setRegistryError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to load APIs.',
        );
      } finally {
        setIsLoadingApis(false);
      }
    }

    void loadApis();
  }, [onUnauthorized]);

  useEffect(() => {
    async function loadEndpoints() {
      if (!selectedApiId) {
        setEndpoints([]);
        setIsLoadingEndpoints(false);
        return;
      }

      const token = localStorage.getItem(
        'nexus_access_token',
      );

      if (!token) {
        onUnauthorized();
        return;
      }

      setIsLoadingEndpoints(true);
      setRegistryError('');

      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/apis/${selectedApiId}/endpoints`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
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
              'Unable to load endpoints.',
            ),
          );
        }

        const data: ApiEndpointSummary[] =
          await response.json();

        setEndpoints(data);
      } catch (caughtError) {
        setEndpoints([]);

        setRegistryError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to load endpoints.',
        );
      } finally {
        setIsLoadingEndpoints(false);
      }
    }

    void loadEndpoints();
  }, [
    onUnauthorized,
    selectedApiId,
  ]);

  return {
    apis,
    endpoints,
    isLoadingApis,
    isLoadingEndpoints,
    registryError,
    clearEndpoints,
  };
}