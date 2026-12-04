'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { createBrowserSession, clearLegacySession, SignInRateLimitError } from '@/components/session-request';

export default function LoginPage() {
  const pending = useRef(false);
  useEffect(() => { clearLegacySession(); }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending.current) return;
    pending.current = true;
    setError('');
    setIsLoading(true);

    try {
      await createBrowserSession(email, password);
      setPassword('');
      window.location.replace('/dashboard');
    } catch (cause) {
      setPassword('');
      setError(cause instanceof SignInRateLimitError
        ? 'Too many sign-in attempts. Please try again later.'
        : 'Unable to sign in. Check your credentials and connection, then try again.');
    } finally {
      pending.current = false;
      setIsLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-6 text-white">
      <div className="w-full max-w-md">
        <div className="mb-10">
          <p className="mb-3 text-sm font-medium uppercase tracking-[0.3em] text-zinc-500">
            Nexus
          </p>

          <h1 className="text-4xl font-semibold tracking-tight">
            Welcome back
          </h1>

          <p className="mt-3 text-sm leading-6 text-zinc-400">
            Sign in to manage your APIs, workflows and executions.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-950 p-7"
        >
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm font-medium text-zinc-300"
            >
              Email
            </label>

            <input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="w-full rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-zinc-600"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-medium text-zinc-300"
            >
              Password
            </label>

            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
              placeholder="Enter your password"
              className="w-full rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-zinc-600"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded-lg bg-white px-4 py-3 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-400">
          New to Nexus? <Link href="/register" className="font-medium text-white underline underline-offset-4">Create an account</Link>
        </p>

        <p className="mt-6 text-center text-xs text-zinc-600">
          Nexus API Integration & Workflow Orchestration Platform
        </p>
      </div>
    </main>
  );
}