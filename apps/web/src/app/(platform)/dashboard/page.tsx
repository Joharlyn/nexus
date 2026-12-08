'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sessionFetch } from '@/components/session-request';
import { DashboardParticleField } from '@/components/dashboard-particle-field';
import { AnalyticsDashboard } from '@/components/analytics/analytics-dashboard';
import { ANALYTICS_RANGES, AnalyticsRequestError, formatUtc, loadAnalytics } from '@/components/analytics/analytics-client';
import type { AnalyticsRange } from '@/components/analytics/analytics-client';

type Result = Awaited<ReturnType<typeof loadAnalytics>>;
type State = {range:AnalyticsRange;revision:number;kind:'ready';data:Result}|{range:AnalyticsRange;revision:number;kind:'error';message:string};
export default function DashboardPage() {
  const router=useRouter();
  const [range,setRange]=useState<AnalyticsRange>('7d');
  const [revision,setRevision]=useState(0);
  const [state,setState]=useState<State|null>(null);
  const current=state?.range===range && state.revision===revision?state:null;
  const data=current?.kind==='ready'?current.data:null;
  useEffect(()=>{
    const controller=new AbortController();
    const isCurrent=()=>!controller.signal.aborted;
    async function load(){
      try {
        const data=await loadAnalytics(process.env.NEXT_PUBLIC_API_URL,range,controller.signal,sessionFetch);
        if(isCurrent()) setState({range,revision,kind:'ready',data});
      } catch(error) {
        if(!isCurrent()) return;
        if(error instanceof AnalyticsRequestError && error.status===401){router.replace('/login');return;}
        setState({range,revision,kind:'error',message:error instanceof AnalyticsRequestError?error.message:'Unable to load dashboard. Please try again.'});
      }
    }
    void load();
    return ()=>controller.abort();
  },[router,range,revision]);
  return <div className="nexus-dashboard mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
    <header className="nexus-dashboard-hero flex flex-wrap items-end justify-between gap-6 rounded-2xl border p-6 sm:p-8">
      <DashboardParticleField />
      <div className="relative min-w-0"><p className="mb-3 text-xs font-semibold uppercase tracking-[0.19em] text-cyan-200">Nexus / Control center</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Dashboard</h1><p className="mt-2 text-lg font-medium text-cyan-100">Everything works better connected.</p><p className="mt-2 text-sm text-zinc-300">Monitor your APIs, workflows and executions.</p></div>
      <div className="relative flex flex-wrap items-center gap-2"><label htmlFor="analytics-range" className="sr-only">Analytics period (UTC)</label><select id="analytics-range" value={range} onChange={event=>{const next=event.target.value as AnalyticsRange;if(ANALYTICS_RANGES.includes(next)&&next!==range){setRange(next);setRevision(v=>v+1);}}} className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white">{ANALYTICS_RANGES.map(r=><option value={r} key={r}>Last {r.slice(0,-1)} days (UTC)</option>)}</select><button type="button" onClick={()=>setRevision(v=>v+1)} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-900">Refresh</button></div>
    </header>
    <div aria-live="polite" aria-busy={current===null}>
      {!current && <p role="status" className="rounded-xl border border-zinc-800 p-5 text-sm text-zinc-400">Loading analytics for {range.slice(0,-1)} days…</p>}
      {current?.kind==='error' && <div role="alert" className="rounded-xl border border-red-900/60 bg-red-950/20 p-5 text-sm text-red-200"><p>{current.message}</p><button type="button" onClick={()=>setRevision(v=>v+1)} className="mt-3 rounded-lg border border-red-800 px-3 py-2 hover:bg-red-950">Try again</button></div>}
    </div>
    {data && <><div className="flex flex-wrap items-center justify-between gap-3 nexus-dashboard-context rounded-xl border px-5 py-4"><div className="min-w-0"><p className="text-[11px] font-medium uppercase tracking-wider text-cyan-200">Current workspace · {data.profile.workspace.role}</p><p className="break-words text-lg font-semibold tracking-tight text-zinc-100">{data.profile.workspace.name}</p><p className="break-all text-xs text-zinc-400">{data.profile.workspace.slug}</p></div><div className="min-w-0 sm:text-right"><p className="text-xs text-zinc-400">Signed in as</p><p className="break-words text-sm font-medium">{data.profile.user.name}</p><p className="break-all text-xs text-zinc-400">{data.profile.user.email}</p></div></div><div className="flex flex-wrap items-center gap-2" aria-label="Workspace shortcuts"><Link href="/apis" className="nexus-quick-link">API registry <span aria-hidden="true">↗</span></Link><Link href="/workflows" className="nexus-quick-link">Workflow studio <span aria-hidden="true">↗</span></Link><Link href="/executions" className="nexus-quick-link">Execution history <span aria-hidden="true">↗</span></Link></div><p className="text-xs text-zinc-400">Period: {data.summary.window.start.slice(0,10)} to {data.summary.window.end.slice(0,10)} (UTC) · Snapshot as of {formatUtc(data.summary.window.end)}</p><AnalyticsDashboard summary={data.summary}/></>}
  </div>;
}
