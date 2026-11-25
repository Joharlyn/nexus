'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type PollingState<T> = {
  endpoint: string;
  data: T | null;
  isLoading: boolean;
  error: string;
  refreshError: string;
};

// A null delay means the resource is no longer expected to change.
type PollingOptions<T> = {
  endpoint: string;
  getNextDelay: (data: T) => number | null;
  errorMessage: string;
};

function initialState<T>(endpoint: string): PollingState<T> {
  return { endpoint, data: null, isLoading: true, error: '', refreshError: '' };
}

export function useExecutionPolling<T>({
  endpoint,
  getNextDelay,
  errorMessage,
}: PollingOptions<T>) {
  const router = useRouter();
  const [state, setState] = useState<PollingState<T>>(() => initialState<T>(endpoint));

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let activeController: AbortController | undefined;
    let requestTimeout: ReturnType<typeof setTimeout> | undefined;
    let lastData: T | null = null;
    let failures = 0;

    function publish(next: Omit<PollingState<T>, 'endpoint'>) {
      if (!disposed) setState({ endpoint, ...next });
    }

    function schedule(delay: number) {
      if (!disposed) timer = setTimeout(() => void load(), delay);
    }

    function unauthorized() {
      localStorage.removeItem('nexus_access_token');
      publish({ data: null, isLoading: false, error: 'Session expired.', refreshError: '' });
      router.replace('/login');
    }

    async function load() {
      if (disposed) return;
      const token = localStorage.getItem('nexus_access_token');
      if (!token) { unauthorized(); return; }

      const controller = new AbortController();
      activeController = controller;
      requestTimeout = setTimeout(() => controller.abort(), 15_000);

      try {
        const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}${endpoint}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (disposed) return;
        if (response.status === 401) { unauthorized(); return; }
        if (response.status >= 400 && response.status < 500 &&
            response.status !== 408 && response.status !== 429) {
          lastData = null;
          publish({
            data: null, isLoading: false,
            error: response.status === 404 ? 'Execution not found.' :
              response.status === 403 ? 'Access denied.' : errorMessage,
            refreshError: '',
          });
          return;
        }
        if (!response.ok) throw new Error(errorMessage);
        const data = await response.json() as T;
        if (disposed) return;
        const nextDelay = getNextDelay(data);
        lastData = data;
        failures = 0;
        publish({ data, isLoading: false, error: '', refreshError: '' });
        if (nextDelay !== null) schedule(nextDelay);
      } catch {
        if (disposed) return;
        failures += 1;
        publish({
          data: lastData, isLoading: false,
          error: lastData === null ? errorMessage + ' Retrying automatically...' : '',
          refreshError: lastData !== null ? 'Live updates interrupted. Retrying automatically...' : '',
        });
        schedule(Math.min(15_000, 1000 * 2 ** Math.min(failures, 4)));
      } finally {
        clearTimeout(requestTimeout);
        activeController = undefined;
      }
    }

    setState(initialState<T>(endpoint));
    void load();
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(requestTimeout);
      activeController?.abort();
    };
  }, [endpoint, errorMessage, getNextDelay, router]);

  const current = state.endpoint === endpoint ? state : initialState<T>(endpoint);
  return current;
}
