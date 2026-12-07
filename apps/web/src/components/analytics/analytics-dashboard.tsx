import Link from 'next/link';
import { ACTIVITY_STATES, formatDuration, formatRate, formatUtc } from './analytics-client';
import type { AnalyticsSummary } from './analytics-client';

const panel = 'min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:p-5';
const labels = { completed:'Completed', failed:'Failed', running:'Running', pending:'Pending' };
const colors = { completed:'bg-emerald-400', failed:'bg-red-400', running:'bg-blue-400', pending:'bg-amber-400' };
const number = (value: number) => value.toLocaleString('en-US');
function Metric({label,value,detail}: {label:string;value:string|number;detail:string}) {
  return <section className={panel}><h3 className="text-sm text-zinc-400">{label}</h3><p className="mt-2 text-[28px] leading-tight font-semibold tracking-tight tabular-nums">{typeof value==='number'?number(value):value}</p><p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{detail}</p></section>;
}
function Activity({summary}:{summary:AnalyticsSummary}) {
  const days=summary.dailyActivity;
  const max=Math.max(1,...days.map(day=>day.total));
  return <section className={panel} aria-labelledby="activity-heading">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h2 id="activity-heading" className="text-lg font-semibold">Execution activity</h2><p className="mt-1 text-sm text-zinc-400">By creation date (UTC), showing current recorded status. Today is partial.</p></div>
      <Link href="/executions" className="text-sm text-cyan-300 hover:underline">View executions →</Link>
    </div>
    <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-300">{ACTIVITY_STATES.map(key=><span key={key} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${colors[key]}`}/>{labels[key]}</span>)}</div>
    {summary.executions.total===0 && <p className="mt-5 rounded-lg border border-zinc-800 p-3 text-sm text-zinc-400">No executions in this period.</p>}
    <div className="mt-6 flex gap-2" aria-hidden="true">
      <div className="flex h-44 shrink-0 flex-col justify-between text-right text-xs tabular-nums text-zinc-400"><span>{number(max)}</span><span>{number(max/2)}</span><span>0</span></div>
      <div className="min-w-0 flex-1 overflow-x-auto pb-2">
        <div className="relative" style={{minWidth:days.length*(days.length<=7?40:8)}}>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-44 border-y border-zinc-800"><div className="absolute inset-x-0 top-1/2 border-t border-dashed border-zinc-800"/></div>
          <div className="relative grid gap-px" style={{gridTemplateColumns:`repeat(${days.length}, minmax(0,1fr))`}}>
            {days.map(day=><div key={day.day} className="min-w-0 text-center" title={`${day.day} UTC: ${day.total} total; ${ACTIVITY_STATES.map(k=>`${day[k]} ${labels[k]}`).join(', ')}`}>
              <div className="mx-auto flex h-44 w-full max-w-12 flex-col-reverse justify-start overflow-hidden rounded-t-sm">{ACTIVITY_STATES.map(k=><div key={k} className={`w-full ${colors[k]}`} style={{height:`${day[k]/max*100}%`}}/>)}</div>

            </div>)}
          </div>
          <div className="mt-2 grid text-[10px] tabular-nums text-zinc-400" style={{gridTemplateColumns:`repeat(${days.length}, minmax(0,1fr))`}}>{days.map((day,i)=>(i===0||i===days.length-1||days.length<=7||(i<days.length-5&&i%(days.length===30?7:22)===0))?<span key={day.day} className={`whitespace-nowrap ${i===0?'justify-self-start':i===days.length-1?'justify-self-end':'justify-self-center'}`} style={{gridColumn:i+1}}>{day.day.slice(5)}</span>:null)}</div>
        </div>
      </div>
    </div>
    <details className="mt-4 text-sm text-zinc-300"><summary className="cursor-pointer text-zinc-300">View daily counts (UTC)</summary><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs tabular-nums"><caption className="sr-only">Daily execution counts in UTC</caption><thead><tr>{['Date','Total','Completed','Failed','Running','Pending'].map(label=><th key={label} scope="col" className="border-b border-zinc-800 px-2 py-2 font-medium">{label}</th>)}</tr></thead><tbody>{days.map(day=><tr key={day.day} className="border-b border-zinc-900"><th scope="row" className="whitespace-nowrap px-2 py-2 font-normal">{day.day}</th><td className="px-2 py-2">{number(day.total)}</td>{ACTIVITY_STATES.map(k=><td key={k} className="px-2 py-2">{number(day[k])}</td>)}</tr>)}</tbody></table></div></details>
  </section>;
}
function WorkflowList({title,description,items,failing=false}:{title:string;description:string;items:AnalyticsSummary['recentWorkflows'];failing?:boolean}) {
  return <section className={panel}><h2 className="text-lg font-semibold">{title}</h2><p className="mt-1 text-sm text-zinc-400">{description}</p>
    {items.length===0?<p className="mt-5 text-sm text-zinc-400">{failing?'No current workflows with failed executions in this period.':'No current workflows executed in this period.'}</p>:<ul className="mt-4 divide-y divide-zinc-800">{items.map(w=><li key={w.id} className="flex items-start justify-between gap-3 py-3"><div className="min-w-0"><Link href={`/workflows/${encodeURIComponent(w.id)}`} className="break-words text-sm font-medium text-cyan-300 hover:underline">{w.name}</Link><p className="mt-1 text-xs text-zinc-400">{failing?'Last failed run created':'Last run created'}: {formatUtc((failing?w.lastFailureAt:w.lastRunAt) ?? w.lastRunAt)}</p></div><div className="shrink-0 text-right text-xs tabular-nums text-zinc-300"><p>{number(w.total)} runs</p><p className={w.failed?'mt-1 text-red-300':'mt-1 text-zinc-400'}>{number(w.failed)} failed</p></div></li>)}</ul>}
    <Link href="/workflows" className="mt-4 inline-block text-sm text-cyan-300 hover:underline">View workflows →</Link>
  </section>;
}
export function AnalyticsDashboard({summary}:{summary:AnalyticsSummary}) {
  const e=summary.executions, r=summary.retry;
  const observed=(value:number)=>r.recordedSteps===0?'—':number(value);
  return <div className="space-y-5">
    <section aria-labelledby="runs-heading"><h2 id="runs-heading" className="mb-3 text-lg font-semibold">Execution performance</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Total executions" value={e.total} detail={`${number(e.completed)} completed · ${number(e.failed)} failed`}/><Metric label="Success rate" value={formatRate(e.successRatePct)} detail={`${number(e.finished)} terminal runs · excludes pending and running`}/><Metric label="Average duration" value={formatDuration(e.averageDurationMs)} detail={`${number(e.durationSampleCount)} measured terminal runs · includes failures`}/><Metric label="Active executions" value={e.running+e.pending} detail={`${number(e.running)} running · ${number(e.pending)} pending`}/></div></section>
    <Activity summary={summary}/>
    <section aria-labelledby="inventory-heading"><h2 id="inventory-heading" className="mb-3 text-lg font-semibold">Workspace inventory</h2><div className="grid gap-3 sm:grid-cols-2"><Metric label="Registered APIs" value={summary.inventory.apis} detail="Current inventory · independent of period"/><Metric label="Workflows" value={summary.inventory.workflows} detail="Current inventory · independent of period"/></div></section>
    <section aria-labelledby="retry-heading"><h2 id="retry-heading" className="text-lg font-semibold">HTTP retries & recovery</h2><p className="mb-3 mt-1 text-sm text-zinc-400">Observed completed attempts only. Missing histories are not zero requests.</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Recorded attempts" value={observed(r.attempts)} detail="Completed attempts in valid histories"/><Metric label="Retries" value={observed(r.retries)} detail={`${observed(r.retriedSteps)} steps with multiple attempts`}/><Metric label="Recovered steps" value={observed(r.recoveredSteps)} detail="Successful step after at least one retry"/><Metric label="History coverage" value={formatRate(r.coveragePct)} detail={`${number(r.recordedSteps)} of ${number(r.eligibleSteps)} eligible HTTP steps`}/></div>
      <div className={`${panel} mt-3`}><h3 className="text-sm font-semibold">History quality & outcomes</h3><p className="mt-2 text-sm text-zinc-400">{r.eligibleSteps===0?'No eligible HTTP steps in this period.':r.recordedSteps===0?'No valid attempt histories available.':r.coveragePct===100?'All eligible steps have valid recorded histories. Open histories may be incomplete.':'Partial coverage: these metrics exclude unavailable and invalid histories.'}</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[{label:'Unavailable histories',value:number(r.unavailableSteps)},{label:'Invalid histories',value:number(r.invalidSteps)},{label:'Failed after retry',value:observed(r.failedStepsWithRetries)},{label:'Terminal failures',value:observed(r.terminalFailureSteps)},{label:'Open histories',value:observed(r.openHistorySteps)}].map(item=><div key={item.label}><dt className="text-xs text-zinc-400">{item.label}</dt><dd className="mt-1 text-xl font-medium tabular-nums">{item.value}</dd></div>)}</dl><p className="mt-4 text-xs text-zinc-400">An open history ends with a scheduled retry; that retry is not counted until completed. Recovery is observed, not proof of causality.</p></div>
    </section>
    <div className="grid gap-4 xl:grid-cols-2"><WorkflowList title="Recently executed workflows" description="Up to 5 current workflows by most recent run in this period." items={summary.recentWorkflows}/><WorkflowList title="Workflows with failures" description="Up to 5 current workflows by failed run count in this period." items={summary.failingWorkflows} failing/></div>
    <p className="text-xs text-zinc-500">Deleted workflows&apos; surviving runs remain in overall metrics, but not in current-workflow lists.</p>
  </div>;
}
