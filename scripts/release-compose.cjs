'use strict';
// Only the dedicated release project is managed. No command removes volumes.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {randomBytes,randomUUID}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const https=require('node:https');
const root=path.resolve(__dirname,'..'), file=path.join(root,'.env.release');
const project='nexus-release', origin='https://localhost:3443';
const env={...process.env};
for(const key of Object.keys(env)) if(key.startsWith('NEXUS_RELEASE_')||key.startsWith('COMPOSE_')) delete env[key];
function docker(args,capture=false){
  const r=spawnSync('docker',args,{cwd:root,env,stdio:capture?['ignore','pipe','pipe']:'inherit',encoding:'utf8',windowsHide:true});
  if(r.error||r.status!==0) throw Error(`Docker ${args[0]} failed (exit ${r.status??'spawn'}).`);
  return capture?r.stdout.trim():undefined;
}
const compose=(args,capture=false)=>docker(['compose','--env-file',file,'-p',project,'-f','compose.release.yml',...args],capture);
function validateEnv(){
  const lines=fs.readFileSync(file,'utf8').trim().split(/\r?\n/);
  assert.equal(lines.length,3,'Unexpected release env format.');
  const values=Object.fromEntries(lines.map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)]}));
  assert(/^[a-f0-9]{48}$/.test(values.NEXUS_RELEASE_DB_PASSWORD??''),'Invalid release DB password format.');
  assert(/^[a-f0-9]{96}$/.test(values.NEXUS_RELEASE_JWT_SECRET??''),'Invalid release JWT key format.');
  assert(/^[A-Za-z0-9+/]{43}=$/.test(values.NEXUS_RELEASE_MASTER_KEY??''),'Invalid release master key format.');
  assert.equal(Buffer.from(values.NEXUS_RELEASE_MASTER_KEY,'base64').length,32);
}
function init(){
  if(fs.existsSync(file)){validateEnv();console.log('Existing release secrets retained.');return;}
  const filter=['--filter',`label=com.docker.compose.project=${project}`,'-q'];
  assert(!docker(['ps','-a',...filter],true)&&!docker(['volume','ls',...filter],true),'Existing release resources without env file. Restore original keys; do not regenerate.');
  fs.writeFileSync(file,`NEXUS_RELEASE_DB_PASSWORD=${randomBytes(24).toString('hex')}\nNEXUS_RELEASE_JWT_SECRET=${randomBytes(48).toString('hex')}\nNEXUS_RELEASE_MASTER_KEY=${randomBytes(32).toString('base64')}\n`,{flag:'wx',mode:0o600});
  console.log('Created .env.release; keep private and retain for persistent data.');
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function call(ca,route,{method='GET',body,cookie,session=true,expected}={}){
  return new Promise((resolve,reject)=>{
    const data=body===undefined?undefined:JSON.stringify(body);
    const headers={Origin:origin,...(session?{'X-Nexus-Session':'1'}:{}),...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}:{})};
    const request=https.request(new URL(route,origin),{method,headers,ca,rejectUnauthorized:true,family:4,signal:AbortSignal.timeout(15000)},res=>{
      const chunks=[];let size=0;
      res.on('error',reject);res.on('data',chunk=>{size+=chunk.length;if(size>4*1024*1024)request.destroy(Error('Response too large.'));else chunks.push(chunk)});
      res.on('end',()=>{if(expected!==undefined&&res.statusCode!==expected){reject(Error(`${method} ${route} expected ${expected}, got ${res.statusCode}`));return;}const text=Buffer.concat(chunks).toString();resolve({status:res.statusCode,headers:res.headers,text,json:()=>JSON.parse(text)});});
    });
    request.on('error',reject);request.end(data);
  });
}
async function smoke(){
  let ca, ready=false;
  for(let i=0;i<30;i++){
    try {ca=compose(['exec','-T','gateway','cat','/data/caddy/pki/authorities/local/root.crt'],true);assert(ca.includes('BEGIN CERTIFICATE'));await call(ca,'/login',{expected:200});await call(ca,'/backend/',{expected:200});ready=true;break;}catch{await sleep(2000);}
  }
  assert(ready,'HTTPS gateway/web/API not ready. Inspect release service logs.');
  const unauth=await call(ca,'/backend/auth/me',{expected:401});assert.equal(unauth.headers['cache-control'],'no-store');
  const account={name:'Release smoke '+randomUUID().slice(0,8),email:`release-${randomUUID()}@example.com`,workspaceName:'Release smoke workspace',password:randomBytes(24).toString('base64')+'Aa1!'};
  await call(ca,'/backend/auth/register',{method:'POST',body:account,expected:201});
  const login=await call(ca,'/backend/auth/session',{method:'POST',body:{email:account.email,password:account.password},expected:204});
  const raw=login.headers['set-cookie']?.find(x=>x.startsWith('__Host-nexus_session='));
  assert(raw,'Secure session cookie missing.');for(const part of ['; Path=/','; HttpOnly','; SameSite=Strict','; Secure'])assert(raw.includes(part),'Cookie attribute missing.');assert(!/;\s*Domain=/i.test(raw));
  const cookie=raw.split(';')[0];const auth={cookie};
  await call(ca,'/backend/auth/me',{...auth,expected:200});
  await call(ca,'/backend/settings/account',{...auth,session:false,method:'PATCH',body:{name:'Not applied'},expected:403});
  const wf=(await call(ca,'/backend/workflows',{...auth,method:'POST',body:{name:'Release smoke workflow'},expected:201})).json();
  const version=wf.versions[0];const route=`/backend/workflows/${wf.id}/versions/${version.id}`;
  const graph={nodes:[{id:'start',type:'start',position:{x:0,y:0},data:{label:'Start'}},{id:'end',type:'end',position:{x:100,y:0},data:{label:'End'}}],edges:[{id:'edge',source:'start',target:'end',type:'smoothstep',sourceHandle:null,targetHandle:null}]};
  const saved=(await call(ca,route+'/definition',{...auth,method:'PATCH',body:{...graph,expectedRevision:version.revision},expected:200})).json();assert.equal(saved.revision,1);
  const published=(await call(ca,route+'/publish',{...auth,method:'POST',body:{expectedRevision:saved.revision},expected:201})).json();assert.equal(published.status,'PUBLISHED');
  const execution=(await call(ca,'/backend/executions',{...auth,method:'POST',body:{workflowId:wf.id,versionId:version.id},expected:201})).json();
  let run;for(let i=0;i<30;i++){run=(await call(ca,`/backend/executions/${execution.id}`,{...auth,expected:200})).json();if(run.status==='COMPLETED'||run.status==='FAILED')break;await sleep(1000);}
  assert.equal(run.status,'COMPLETED');assert.equal(run.steps.length,2);assert(run.steps.every(s=>s.status==='SUCCESS'));
  const analytics=(await call(ca,'/backend/observability/summary?range=7d',{...auth,expected:200})).json();assert.equal(analytics.executions.completed,1);
  const logout=await call(ca,'/backend/auth/session',{...auth,method:'DELETE',expected:204});assert(logout.headers['set-cookie']?.some(s=>s.startsWith('__Host-nexus_session=;')&&s.includes('Max-Age=0')));
  console.log('RELEASE HTTPS SMOKE PASSED: verified local CA, web, API, secure cookie, CSRF, workflow, worker, analytics and logout.');
  console.log('Synthetic account and workflow retained only in dedicated release database.');
}
(async()=>{const action=process.argv[2];if(action==='init'){init();return;}validateEnv();if(action==='up'){compose(['config','--quiet']);compose(['build','migrate']);compose(['up','-d','--no-build']);compose(['ps','-a']);}else if(action==='status')compose(['ps','-a']);else if(action==='smoke')await smoke();else if(action==='down')compose(['down']);else throw Error('Use init, up, status, smoke or down.');})().catch(e=>{console.error(e.message);process.exitCode=1;});
