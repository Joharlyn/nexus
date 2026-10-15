'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Profile = {
  user: {
    id: string;
    name: string;
    email: string;
    createdAt: string;
  };
  workspace: {
    id: string;
    name: string;
    slug: string;
    role: string;
  } | null;
};

type ApiSummary = {
  id: string;
};

export default function DashboardPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [apiCount, setApiCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadDashboard() {
      const token = localStorage.getItem('nexus_access_token');

      if (!token) {
        router.replace('/login');
        return;
      }

      try {
        const [profileResponse, apisResponse] = await Promise.all([
          fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/me`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),

          fetch(`${process.env.NEXT_PUBLIC_API_URL}/apis`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),
        ]);

        if (
          profileResponse.status === 401 ||
          apisResponse.status === 401
        ) {
          localStorage.removeItem('nexus_access_token');
          router.replace('/login');
          return;
        }

        if (!profileResponse.ok || !apisResponse.ok) {
          throw new Error('Unable to load dashboard');
        }

        const profileData: Profile =
          await profileResponse.json();

        const apisData: ApiSummary[] =
          await apisResponse.json();

        setProfile(profileData);
        setApiCount(apisData.length);
      } catch {
        console.error('Unable to load dashboard data.');
      } finally {
        setIsLoading(false);
      }
    }

    void loadDashboard();
  }, [router]);

  if (isLoading) {
    return (
      <div className="text-sm text-zinc-500">
        Loading dashboard...
      </div>
    );
  }

  if (!profile) {
    return null;
  }

  const firstName = profile.user.name.split(' ')[0];

  return (
    <div className="max-w-5xl">
      <div className="mb-10">
        <p className="mb-3 text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">
          Overview
        </p>

        <h1 className="text-4xl font-semibold tracking-tight">
          Welcome back, {firstName}
        </h1>

        <p className="mt-3 text-zinc-400">
          Monitor your APIs, workflows and executions from your workspace.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
          <p className="text-sm text-zinc-500">
            Current workspace
          </p>

          <h2 className="mt-2 text-xl font-semibold">
            {profile.workspace?.name ?? 'No workspace'}
          </h2>

          {profile.workspace && (
            <div className="mt-5 flex items-center gap-3">
              <span className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300">
                {profile.workspace.role}
              </span>

              <span className="text-xs text-zinc-600">
                {profile.workspace.slug}
              </span>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
          <p className="text-sm text-zinc-500">
            Signed in as
          </p>

          <h2 className="mt-2 text-xl font-semibold">
            {profile.user.name}
          </h2>

          <p className="mt-2 text-sm text-zinc-400">
            {profile.user.email}
          </p>
        </section>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-3">
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
          <p className="text-sm text-zinc-500">
            APIs
          </p>

          <p className="mt-3 text-3xl font-semibold">
            {apiCount}
          </p>

          <p className="mt-2 text-xs text-zinc-600">
            Registered APIs
          </p>
        </section>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
          <p className="text-sm text-zinc-500">
            Workflows
          </p>

          <p className="mt-3 text-3xl font-semibold">
            0
          </p>

          <p className="mt-2 text-xs text-zinc-600">
            Created workflows
          </p>
        </section>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
          <p className="text-sm text-zinc-500">
            Executions
          </p>

          <p className="mt-3 text-3xl font-semibold">
            0
          </p>

          <p className="mt-2 text-xs text-zinc-600">
            Workflow executions
          </p>
        </section>
      </div>
    </div>
  );
}