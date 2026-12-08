'use strict';
// Read-only source; restore only into a uniquely owned, networkless container.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {spawnSync}=require('node:child_process');
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const project='nexus-release', db='nexus_release';
const tables=['Api','ApiEndpoint','Credential','User','Workflow','WorkflowExecution','WorkflowExecutionStep','WorkflowVersion','Workspace','WorkspaceMember','_prisma_migrations'].sort();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function requireTrue(ok,msg){if(!ok)throw Error(msg);}
function docker(args,options={}){
  const r=spawnSync('docker',args,{cwd:root,env:options.env??process.env,stdio:options.stdio??['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:1024*1024,windowsHide:true});
  if(r.error||r.status!==0)throw Error(`Docker ${args[0]} failed (exit ${r.status??'spawn'}). Inspect locally; no secret output is printed.`);
  return (r.stdout??'').trim();
}
function inspect(id){return JSON.parse(docker(['inspect','--type','container',id]))[0];}
function source(){
  const i=inspect('nexus-release-postgres-1');
  requireTrue(i.Name==='/nexus-release-postgres-1'&&i.State.Running&&i.State.Health?.Status==='healthy'&&i.Config.Labels?.['com.docker.compose.project']===project&&i.Config.Labels?.['com.docker.compose.service']==='postgres'&&i.Config.Image==='postgres:17-alpine'&&i.Config.Env.includes(`POSTGRES_DB=${db}`)&&i.Config.Env.includes(`POSTGRES_USER=${db}`)&&i.Mounts.some(m=>m.Name==='nexus-release_postgres_data'&&m.Destination==='/var/lib/postgresql/data')&&Object.values(i.NetworkSettings.Ports??{}).every(x=>x===null),'Unexpected release database identity.');
  return i;
}
const pg=(id,sql)=>docker(['exec',id,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U',db,'-d',db,'-c',sql]);
function fingerprint(id){
  const names=pg(id,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE \"C\";").split(/\r?\n/).filter(Boolean).sort();
  requireTrue(JSON.stringify(names)===JSON.stringify(tables),'Unexpected public table inventory.');
  const parts=tables.map(t=>`SELECT '${t}' AS name, count(*) AS rows, encode(sha256(convert_to(coalesce(string_agg(row_hash,'' ORDER BY row_hash COLLATE "C"),''),'UTF8')),'hex') AS fingerprint FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS row_hash FROM public."${t}" t) s`);
  // Each SELECT is in one statement/snapshot, including active-state and migration gates.
  const sql=`SELECT json_build_object('tables',(SELECT json_agg(x ORDER BY name COLLATE "C") FROM (${parts.join(' UNION ALL ')}) x),'active',(SELECT count(*) FROM public."WorkflowExecution" WHERE status::text IN ('PENDING','RUNNING')),'completed',(SELECT count(*) FROM public."WorkflowExecution" WHERE status::text='COMPLETED'),'migrations',(SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),'migrationRows',(SELECT count(*) FROM public."_prisma_migrations"));`;
  const result=JSON.parse(pg(id,sql));
  requireTrue(result.active===0&&result.completed>=1&&result.migrations===8&&result.migrationRows===8,'Expected idle release with completed smoke execution and eight applied migrations.');
  return result;
}
function hashFile(file){return new Promise((resolve,reject)=>{const h=createHash('sha256'),s=fs.createReadStream(file);s.on('data',d=>h.update(d));s.on('error',reject);s.on('end',()=>resolve(h.digest('hex')));});}
async function main(){
  requireTrue(process.argv.length===2,'Run without arguments.');
  const src=source();
  const before=fingerprint(src.Id);
  const parent=path.join(os.homedir(),'.nexus-release-backups');
  fs.mkdirSync(parent,{recursive:true,mode:0o700});
  const realParent=fs.realpathSync(parent), relative=path.relative(fs.realpathSync(root),realParent);
  requireTrue(relative.startsWith('..'+path.sep)||path.isAbsolute(relative),'Backup directory must be outside repository.');
  const token=randomUUID(), dir=path.join(realParent,`release-${new Date().toISOString().replace(/[:.]/g,'-')}-${token.slice(0,8)}`);
  fs.mkdirSync(dir,{mode:0o700});
  const dump=path.join(dir,'nexus_release.dump');
  const fd=fs.openSync(dump,'wx',0o600);
  try{docker(['exec',src.Id,'pg_dump','-U',db,'-d',db,'--format=custom','--no-owner','--no-privileges'],{stdio:['ignore',fd,'pipe']});}finally{fs.closeSync(fd);}
  requireTrue(fs.statSync(dump).size>0,'Empty dump.');
  const digest=await hashFile(dump);
  const name=`nexus-release-restore-${token}`; let owned;
  try{
    owned=docker(['run','-d','--name',name,'--label',`nexus.restore.token=${token}`,'--network','none','-e',`POSTGRES_USER=${db}`,'-e',`POSTGRES_DB=${db}`,'-e','POSTGRES_PASSWORD',src.Image],{env:{...process.env,POSTGRES_PASSWORD:randomBytes(24).toString('hex')}});
    requireTrue(/^[a-f0-9]{64}$/.test(owned),'Unexpected restore container ID.');
    const target=inspect(owned);
    requireTrue(target.Id!==src.Id&&target.Name===`/${name}`&&target.Config.Labels?.['nexus.restore.token']===token&&target.HostConfig.NetworkMode==='none'&&target.Image===src.Image,'Unexpected restoration target.');
    let ready=false;
    for(let i=0;i<60;i++){
      // The initialization-only server listens on Unix sockets; TCP readiness ensures initialization completed.
      try{docker(['exec',owned,'pg_isready','-h','127.0.0.1','-U',db,'-d',db]);ready=true;break;}catch{await sleep(1000);}
    }
    requireTrue(ready,'Restore PostgreSQL not ready.');
    requireTrue(pg(owned,"SELECT count(*) FROM pg_tables WHERE schemaname='public';")==='0','Restore database is not empty.');
    const input=fs.openSync(dump,'r');
    try{docker(['exec','-i',owned,'pg_restore','-U',db,'-d',db,'--exit-on-error','--single-transaction','--no-owner','--no-privileges'],{stdio:[input,'ignore','pipe']});}finally{fs.closeSync(input);}
    const restored=fingerprint(owned), after=fingerprint(src.Id);
    requireTrue(JSON.stringify(before)===JSON.stringify(after),'Source changed during rehearsal; repeat during idle window.');
    requireTrue(JSON.stringify(before)===JSON.stringify(restored),'Restored data fingerprint differs.');
    requireTrue(await hashFile(dump)===digest,'Backup hash changed.');
    const evidence={createdAt:new Date().toISOString(),database:db,bytes:fs.statSync(dump).size,sha256:digest,tableCounts:before.tables.map(({name,rows})=>({name,rows})),completed:before.completed,appliedMigrations:before.migrations,allRowFingerprintsMatched:true,sourceUnchanged:true,scope:'PostgreSQL logical backup; no Redis, CA or keys restored'};
    fs.writeFileSync(path.join(dir,'verification.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx',mode:0o600});
    console.log('NEXUS BACKUP RESTORE VERIFIED '+JSON.stringify(evidence));
    console.log('Private backup location: '+dir+' (do not upload the dump or release secrets).');
  }finally{
    if(owned&&/^[a-f0-9]{64}$/.test(owned)){
      const t=inspect(owned);
      requireTrue(t.Id!==src.Id&&t.Name===`/${name}`&&t.Config.Labels?.['nexus.restore.token']===token,'Refusing to remove unexpected container.');
      docker(['rm','-f','-v',owned]);console.log('Temporary restore container removed.');
    }
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
