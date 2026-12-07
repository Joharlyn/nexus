'use client';

import { AuthRouteLink } from '@/components/auth/auth-route-link';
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
    <>
        <div className="mb-8">
          <p className="nexus-auth-eyebrow">
            YOUR WORKSPACE
          </p>

          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">
            Welcome back
          </h1>

          <p className="mt-3 text-sm leading-6 text-zinc-400">
            Sign in to manage your APIs, workflows and executions.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-5" aria-busy={isLoading}
        >
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm font-medium text-zinc-300"
            >
              Email
            </label>

            <input
              id="email" name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="nexus-auth-input"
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
              id="password" name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
              placeholder="Enter your password"
              className="nexus-auth-input"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="nexus-auth-submit"
          >
            {isLoading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-400">
          New to Nexus? <AuthRouteLink href="/register" className="font-medium text-cyan-200 underline underline-offset-4">Create an account</AuthRouteLink>
        </p>

        <p className="mt-6 text-center text-xs text-zinc-400">
          Nexus API Integration & Workflow Orchestration Platform
        </p>
    </>
  );
}