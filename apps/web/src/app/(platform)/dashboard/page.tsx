'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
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
    const token=localStorage.getItem('nexus_access_token') ?? '';
    const isCurrent=()=>!controller.signal.aborted && localStorage.getItem('nexus_access_token')=== (token || null);
    if(!token){router.replace('/login');return ()=>controller.abort();}
    async function load(){
      try {
        const data=await loadAnalytics(process.env.NEXT_PUBLIC_API_URL,token,range,controller.signal);
        if(isCurrent()) setState({range,revision,kind:'ready',data});
      } catch(error) {
        if(!isCurrent()) return;
        if(error instanceof AnalyticsRequestError && error.status===401){localStorage.removeItem('nexus_access_token');router.replace('/login');return;}
        setState({range,revision,kind:'error',message:error instanceof AnalyticsRequestError?error.message:'Unable to load dashboard. Please try again.'});
      }
    }
    void load();
    return ()=>controller.abort();
  },[router,range,revision]);
  return <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0"><p className="mb-2 text-sm font-medium uppercase tracking-[0.25em] text-zinc-500">Overview</p><h1 className="text-4xl font-semibold tracking-tight">{data?`Welcome back, ${data.profile.user.name.trim().split(/\s+/)[0]}`:'Dashboard'}</h1><p className="mt-2 text-zinc-400">Monitor your APIs, workflows and executions.</p></div>
      <div className="flex flex-wrap items-center gap-2"><label htmlFor="analytics-range" className="sr-only">Analytics period (UTC)</label><select id="analytics-range" value={range} onChange={event=>{const next=event.target.value as AnalyticsRange;if(ANALYTICS_RANGES.includes(next)&&next!==range){setRange(next);setRevision(v=>v+1);}}} className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white">{ANALYTICS_RANGES.map(r=><option value={r} key={r}>Last {r.slice(0,-1)} days (UTC)</option>)}</select><button type="button" onClick={()=>setRevision(v=>v+1)} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-900">Refresh</button></div>
    </header>
    <div aria-live="polite" aria-busy={current===null}>
      {!current && <p role="status" className="rounded-xl border border-zinc-800 p-5 text-sm text-zinc-400">Loading analytics for {range.slice(0,-1)} days…</p>}
      {current?.kind==='error' && <div role="alert" className="rounded-xl border border-red-900/60 bg-red-950/20 p-5 text-sm text-red-200"><p>{current.message}</p><button type="button" onClick={()=>setRevision(v=>v+1)} className="mt-3 rounded-lg border border-red-800 px-3 py-2 hover:bg-red-950">Try again</button></div>}
    </div>
    {data && <><div className="grid gap-3 sm:grid-cols-2"><section className="min-w-0 rounded-2xl border border-zinc-800 bg-zinc-950 p-5"><p className="text-sm text-zinc-400">Current workspace</p><h2 className="mt-2 break-words text-xl font-semibold">{data.profile.workspace.name}</h2><p className="mt-2 break-words text-sm text-zinc-400">{data.profile.workspace.role} · {data.profile.workspace.slug}</p></section><section className="min-w-0 rounded-2xl border border-zinc-800 bg-zinc-950 p-5"><p className="text-sm text-zinc-400">Signed in as</p><h2 className="mt-2 break-words text-xl font-semibold">{data.profile.user.name}</h2><p className="mt-2 break-words text-sm text-zinc-400">{data.profile.user.email}</p></section></div><p className="text-xs text-zinc-400">Period: {data.summary.window.start.slice(0,10)} to {data.summary.window.end.slice(0,10)} (UTC) · Snapshot as of {formatUtc(data.summary.window.end)}</p><AnalyticsDashboard summary={data.summary}/></>}
  </div>;
}
