import { buildHttpRequestUrl, getHttpPathParameterNames, normalizeEndpointRequestConfig, normalizeCredentialReference, type EndpointRequestConfig, type HttpRequestParameter } from '@nexus/execution-engine';

export type EndpointTarget = { id: string; apiId: string; name: string; method: string; path: string; requestConfig?: unknown; updatedAt: string };
export type EndpointDraft = { pathParameters: Record<string,string>; queryParameters: HttpRequestParameter[]; headers: HttpRequestParameter[]; hasBody: boolean; bodyText: string; timeout: string };
export type EndpointTestResult = { outcome: 'HTTP_RESPONSE' | 'BLOCKED' | 'TIMEOUT' | 'TRANSPORT_ERROR'; status: number | null; durationMs: number; bodyKind: 'json' | 'text' | 'empty' | 'omitted'; body: string | null; truncated: boolean };
const invalid = () => new Error('Invalid endpoint configuration or response.');
export function createEndpointDraft(target: EndpointTarget): EndpointDraft {
  const c = normalizeEndpointRequestConfig(target.method, target.path, target.requestConfig ?? undefined);
  return { pathParameters: Object.fromEntries(getHttpPathParameterNames(target.path).map(name=>[name,c.pathParameters[name] ?? ''])),
    queryParameters: c.queryParameters, headers: c.headers, hasBody: Object.hasOwn(c,'body'),
    bodyText: c.body === undefined ? '' : JSON.stringify(c.body,null,2), timeout: String(c.timeoutMs) };
}
export function configFromDraft(target: EndpointTarget, draft: EndpointDraft): EndpointRequestConfig {
  if (!/^\d+$/.test(draft.timeout) || (draft.hasBody && draft.bodyText.length > 262_144)) throw invalid();
  let body: unknown;
  if(draft.hasBody) { try { body=JSON.parse(draft.bodyText); } catch { throw invalid(); } }
  return normalizeEndpointRequestConfig(target.method,target.path,{pathParameters:draft.pathParameters,
    queryParameters:draft.queryParameters,headers:draft.headers,timeoutMs:Number(draft.timeout),...(draft.hasBody?{body}:{})});
}
export function buildEndpointTestPayload(target: EndpointTarget, baseUrl: string, draft: EndpointDraft, credentialId: string, confirmed: boolean) {
  const requestConfig = configFromDraft(target,draft);
  // Check required path values and destination construction before sending to Nexus.
  buildHttpRequestUrl(baseUrl,target.path,requestConfig);
  if(target.method !== 'GET' && confirmed !== true) throw invalid();
  return {requestConfig,...(target.method !== 'GET'?{confirmMutation:true}:{}),
    ...(credentialId?normalizeCredentialReference({credentialId}):{})};
}
export function endpointResourcePath(apiId: string, endpointId: string): string {
  for(const id of [apiId,endpointId]) if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw invalid();
  return `/apis/${apiId}/endpoints/${endpointId}`;
}
export function readEndpointTestResult(value: unknown): EndpointTestResult {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw invalid();
  const r=value as Record<string,unknown>;
  if(typeof r.durationMs!=='number'||!Number.isSafeInteger(r.durationMs)||r.durationMs<0||typeof r.truncated!=='boolean') throw invalid();
  if(r.outcome==='HTTP_RESPONSE') {
    if(typeof r.status!=='number'||!Number.isInteger(r.status)||r.status<200||r.status>599) throw invalid();
    if(r.bodyKind==='json'||r.bodyKind==='text') {
      // A replacement character can expand invalid UTF-8 in an unauthenticated preview.
      // The server caps the source bytes, hence also the UTF-16 code units.
      if(typeof r.body!=='string'||r.body.length>65_536) throw invalid();
    } else if((r.bodyKind!=='empty'&&r.bodyKind!=='omitted')||r.body!==null||r.truncated) throw invalid();
    return {outcome:r.outcome,status:r.status,durationMs:r.durationMs,bodyKind:r.bodyKind,body:r.body as string|null,truncated:r.truncated};
  }
  if((r.outcome!=='BLOCKED'&&r.outcome!=='TIMEOUT'&&r.outcome!=='TRANSPORT_ERROR')||r.status!==null||r.bodyKind!=='empty'||r.body!==null||r.truncated) throw invalid();
  return {outcome:r.outcome,status:null,durationMs:r.durationMs,bodyKind:'empty',body:null,truncated:false};
}
export function endpointTestError(status: number): string {
  switch(status) {
    case 400: return 'Invalid configuration or destination. Check the request settings.';
    case 401: return 'Session expired. Sign in again.';
    case 403: return 'You do not have permission for this operation.';
    case 404: return 'Endpoint or credential is unavailable. Reopen the API.';
    case 409: return 'The endpoint changed. Reopen the API before saving.';
    case 413: return 'Request is too large.';
    case 429: return 'Endpoint testing capacity reached. Try again later.';
    default: return 'Nexus could not confirm the operation. Refresh before retrying; an external request may have completed.';
  }
}
export function readSavedEndpointConfig(value: unknown,target: EndpointTarget): {requestConfig: EndpointRequestConfig|null; updatedAt:string} {
  if(!value || typeof value!=='object'||Array.isArray(value)) throw invalid();
  const r=value as Record<string,unknown>;
  if(r.id!==target.id||r.apiId!==target.apiId||r.method!==target.method||r.path!==target.path||typeof r.updatedAt!=='string'||!Number.isFinite(Date.parse(r.updatedAt))||r.requestConfig===undefined) throw invalid();
  return {requestConfig:r.requestConfig===null?null:normalizeEndpointRequestConfig(target.method,target.path,r.requestConfig),updatedAt:r.updatedAt};
}
