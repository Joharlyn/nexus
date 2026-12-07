'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { type HttpRequestParameter, type CredentialMetadata, type EndpointRequestConfig } from '@nexus/execution-engine';
import { sessionFetch } from '../session-request';
import { matchingCredentials, readCredentialList, credentialKindLabels } from '../credentials/credential-client';
import { buildEndpointTestPayload, configFromDraft, createEndpointDraft, endpointResourcePath, endpointTestError, readEndpointTestResult, readSavedEndpointConfig, type EndpointTarget, type EndpointDraft, type EndpointTestResult } from './endpoint-test-client';

const field = 'w-full min-w-0 rounded-md border border-[#354650] bg-zinc-950 px-3 py-2 text-sm text-zinc-100';
const button = 'rounded-md border border-[#354650] px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800 disabled:opacity-50';
function Rows({title,rows,onChange}:{title:string;rows:HttpRequestParameter[];onChange:(rows:HttpRequestParameter[])=>void}) {
  const edit=(i:number,patch:Partial<HttpRequestParameter>)=>onChange(rows.map((r,n)=>n===i?{...r,...patch}:r));
  return <section className="space-y-2"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{title}</h3><button type="button" className={button} disabled={rows.length>=100} onClick={()=>onChange([...rows,{key:'',value:'',enabled:true}])}>Add row</button></div>
    {rows.length===0&&<p className="text-xs text-zinc-400">No rows.</p>}
    {rows.map((row,i)=><div key={i} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto]">
      <input type="checkbox" aria-label={`${title} row ${i+1} enabled`} checked={row.enabled} onChange={e=>edit(i,{enabled:e.target.checked})}/>
      <input aria-label={`${title} row ${i+1} name`} className={field} placeholder="Name" value={row.key} onChange={e=>edit(i,{key:e.target.value})}/>
      <input aria-label={`${title} row ${i+1} value`} className={field} placeholder="Value" value={row.value} onChange={e=>edit(i,{value:e.target.value})}/>
      <button type="button" className={button} aria-label={`Remove ${title} row ${i+1}`} onClick={()=>onChange(rows.filter((_,n)=>n!==i))}>Remove</button>
    </div>)}
  </section>;
}
function initial(target:EndpointTarget) {try{return {draft:createEndpointDraft(target),error:''};}catch{return {draft:null,error:'Stored configuration is invalid. Clear defaults or reopen the API.'};}}
export function EndpointTestPanel({target,baseUrl,onClose,onSaved}:{target:EndpointTarget;baseUrl:string;onClose:()=>void;onSaved:(config:EndpointRequestConfig|null,updatedAt:string)=>void}) {
  const router=useRouter();
  const [starting]=useState(()=>initial(target));
  const [draft,setDraft]=useState<EndpointDraft|null>(starting.draft);
  const [saved,setSaved]=useState<unknown>(target.requestConfig??null);
  const [credentialId,setCredentialId]=useState('');
  const [credentials,setCredentials]=useState<CredentialMetadata[]>([]);
  const [credentialState,setCredentialState]=useState<'loading'|'ready'|'unavailable'>('loading');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState<'test'|'save'|null>(null);
  const [error,setError]=useState(starting.error);
  const [notice,setNotice]=useState('');
  const [result,setResult]=useState<EndpointTestResult|null>(null);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{
    const abort=new AbortController();
    void (async()=>{try {
      const res=await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}/credentials?apiId=${encodeURIComponent(target.apiId)}`,{signal:abort.signal});
      if(abort.signal.aborted)return;
      if(res.status===401){router.replace('/login');return;}
      if(!res.ok)throw new Error();
      const rows=matchingCredentials(readCredentialList(await res.json()),target.apiId,baseUrl);
      if(!abort.signal.aborted){setCredentials(rows);setCredentialState('ready');}
    }catch{if(!abort.signal.aborted){setCredentials([]);setCredentialState('unavailable');}}})();
    return ()=>abort.abort();
  },[target.apiId,baseUrl,router]);
  function change(patch:Partial<EndpointDraft>){setDraft(d=>d?{...d,...patch}:d);setConfirmed(false);setResult(null);setNotice('');setError('');}
  function reset(){try{setDraft(createEndpointDraft({...target,requestConfig:saved}));setError('');}catch{setDraft(null);setError('Stored configuration is invalid. Clear defaults or reopen the API.');}setConfirmed(false);setResult(null);setNotice('');}
  async function run(kind:'test'|'save'|'clear') {
    if(active.current)return;
    setError('');setNotice('');setResult(null);
    let payload:unknown;
    try {
      if(kind==='clear')payload={requestConfig:null};
      else if(!draft)throw new Error();
      else if(kind==='save')payload={requestConfig:configFromDraft(target,draft)};
      else {
        if(credentialId&&(credentialState!=='ready'||!credentials.some(r=>r.id===credentialId)))throw new Error();
        payload=buildEndpointTestPayload(target,baseUrl,draft,credentialId,confirmed);
      }
    }catch{setError('Check the path values, enabled rows, JSON body, timeout and confirmation.');return;}
    if(kind==='clear'&&!window.confirm('Remove saved request defaults?'))return;
    if(kind==='save'&&!window.confirm('Save these non-secret request defaults? The selected credential will not be saved.'))return;
    const abort=new AbortController();active.current=abort;setBusy(kind==='test'?'test':'save');setConfirmed(false);
    try {
      const path=endpointResourcePath(target.apiId,target.id);
      const res=await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}${path}${kind==='test'?'/test':''}`,{
        method:kind==='test'?'POST':'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:abort.signal,
      });
      if(abort.signal.aborted)return;
      if(res.status===401){router.replace('/login');return;}
      if(!res.ok){setError(endpointTestError(res.status));return;}
      const data:unknown=await res.json();if(abort.signal.aborted)return;
      if(kind==='test')setResult(readEndpointTestResult(data));
      else {
        const next=readSavedEndpointConfig(data,target);
        setSaved(next.requestConfig);
        onSaved(next.requestConfig,next.updatedAt);
        const updated=initial({...target,requestConfig:next.requestConfig});
        setDraft(updated.draft);setError(updated.error);
        setNotice(kind==='clear'?'Saved defaults cleared.':'Request defaults saved.');
      }
    }catch{if(!abort.signal.aborted)setError(endpointTestError(500));}
    finally{if(active.current===abort){active.current=null;if(!abort.signal.aborted)setBusy(null);}}
  }
  return <div className="nexus-resource mx-auto max-w-6xl space-y-5">
    <button type="button" className={button} disabled={busy!==null} onClick={onClose}>← Back to endpoints</button>
    <header><p className="text-xs uppercase tracking-widest text-zinc-400">API Registry / Endpoint testing</p><h1 className="mt-2 text-2xl font-semibold">{target.name}</h1><p className="mt-2 break-all font-mono text-sm text-zinc-400">{target.method} · {baseUrl} · {target.path}</p></header>
    <p className="text-sm text-zinc-400">Test once using the registered destination. Edits are temporary until saved. Never enter secrets into request defaults; use stored credentials.</p>
    {error&&<p role="alert" className="rounded border border-red-900 p-3 text-sm text-red-300">{error}</p>}
    {notice&&<p role="status" className="text-sm text-emerald-400">{notice}</p>}
    <fieldset disabled={busy!==null} className="nexus-resource-surface space-y-5 rounded-xl border p-5 disabled:opacity-70">
      {draft&&<>
        <section className="space-y-2"><h3 className="text-sm font-semibold">Path parameters</h3>{Object.entries(draft.pathParameters).length===0&&<p className="text-xs text-zinc-400">No path parameters.</p>}{Object.entries(draft.pathParameters).map(([name,value])=><label key={name} className="block space-y-1 text-xs text-zinc-400">{name}<input className={field} value={value} onChange={e=>change({pathParameters:{...draft.pathParameters,[name]:e.target.value}})}/></label>)}</section>
        <Rows title="Query parameters" rows={draft.queryParameters} onChange={queryParameters=>change({queryParameters})}/>
        <Rows title="Headers" rows={draft.headers} onChange={headers=>change({headers})}/>
        {target.method!=='GET'&&<section className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={draft.hasBody} onChange={e=>change({hasBody:e.target.checked})}/>Send JSON body</label>{draft.hasBody&&<textarea aria-label="JSON body" rows={6} className={`${field} font-mono`} value={draft.bodyText} onChange={e=>change({bodyText:e.target.value})} placeholder='null'/>}</section>}
        <label className="block space-y-1 text-sm">Timeout (ms, 1000–30000)<input className={field} type="number" min={1000} max={30000} step={1} value={draft.timeout} onChange={e=>change({timeout:e.target.value})}/></label>
        <section className="space-y-2"><label className="block space-y-1 text-sm">Authentication (this test only)<select className={field} value={credentialId} onChange={e=>{setCredentialId(e.target.value);setConfirmed(false);setResult(null);}}><option value="">None — public request</option>{credentials.map(r=><option key={r.id} value={r.id}>{r.name} — {credentialKindLabels[r.kind]}</option>)}</select></label><p className="text-xs text-zinc-400">{credentialState==='loading'?'Loading credentials…':credentialState==='unavailable'?'Credential list unavailable. Public requests are still allowed.':credentials.length===0?'No stored credentials match this API origin.':'Only the selected ID is sent; Nexus checks current owner access.'}</p></section>
        {target.method!=='GET'&&<label className="flex items-start gap-2 rounded border border-amber-800 p-3 text-sm text-amber-300"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I understand this request may modify data on the external service.</label>}
        <div className="flex flex-wrap gap-2"><button type="button" disabled={(target.method!=='GET'&&!confirmed)||Boolean(credentialId&&credentialState!=='ready')} className="rounded-md bg-cyan-200 px-4 py-2 text-sm font-semibold text-cyan-950 disabled:opacity-50" onClick={()=>void run('test')}>{busy==='test'?'Sending…':'Send test'}</button><button type="button" className={button} onClick={()=>void run('save')}>Save defaults</button><button type="button" className={button} onClick={reset}>Reset draft</button></div>
      </>}
      <button type="button" className={button} onClick={()=>void run('clear')}>Clear saved defaults</button>
    </fieldset>
    {busy&&<p role="status" className="text-sm text-zinc-400">{busy==='test'?'Waiting for external response. Leaving this page does not undo remote effects.':'Saving defaults…'}</p>}
    <section aria-label="Endpoint response" className="nexus-resource-surface space-y-3 rounded-xl border p-5"><h2 className="font-semibold">Response</h2>{!result?<p className="text-sm text-zinc-400">No response yet.</p>:<>
      <div className="flex flex-wrap items-center gap-3 text-sm"><span className={result.status!==null&&result.status<300?'text-emerald-400':'text-amber-300'}>{result.outcome==='HTTP_RESPONSE'?`HTTP ${result.status}`:result.outcome.replaceAll('_',' ')}</span><span className="text-zinc-400">{result.durationMs} ms</span><span className="text-zinc-400">{result.bodyKind}</span></div>
      {result.truncated&&<p className="text-sm text-amber-300">Preview truncated to the server limit.</p>}
      {result.body!==null?<pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-zinc-950 p-3 text-xs">{result.body}</pre>:<p className="text-sm text-zinc-400">{result.bodyKind==='omitted'?'Body omitted for safety or unsupported content.':'No response body available.'}</p>}
      {target.method!=='GET'&&(result.outcome==='TIMEOUT'||result.outcome==='TRANSPORT_ERROR'||(result.status!==null&&result.status>=400))&&<p role="status" className="text-sm text-amber-300">The external service may have applied the change. Verify before sending another request.</p>}
      <p className="text-xs text-zinc-400">Response data may be sensitive. It is not saved in workflow history.</p>
    </>}</section>
  </div>;
}
