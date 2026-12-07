import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@nexus/database';
import { PrismaPg } from '@prisma/adapter-pg';
import { WorkflowService } from './workflow.service';
import type { PrismaService } from '../prisma/prisma.service';

const url = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('Workflow revision and single draft — isolated PostgreSQL', () => {
  let db: PrismaClient;
  let service: WorkflowService;
  let verified = false;
  let ownerId: string;
  let workspaceId: string;
  const suffix = randomUUID();
  const email = `version-owner-${suffix}@example.test`;
  const slug = `version-owner-${suffix}`;
  const graph = (label: string) => ({nodes: [{id:'start',type:'start',position:{x:0,y:0},data:{label}}],edges: []});

  beforeAll(async () => {
    const target = new URL(url!);
    if (target.protocol !== 'postgresql:' || target.hostname !== '127.0.0.1' ||
        target.port !== '55432' || target.pathname !== '/nexus_analytics_test' ||
        target.username !== 'nexus_test' || target.search !== '?schema=public' || target.hash) {
      throw new Error('Use only the dedicated loopback PostgreSQL integration database on port 55432.');
    }
    db = new PrismaClient({adapter: new PrismaPg({connectionString: url!})});
    await db.$connect();
    const actual = await db.$queryRaw<Array<{name: string}>>`SELECT current_database() AS name`;
    if (actual[0]?.name !== 'nexus_analytics_test') throw new Error('Unexpected test database.');
    verified = true;
    const fixture = await db.$transaction(async tx => {
      const user = await tx.user.create({data:{name:'Synthetic revision fixture',email,passwordHash:'synthetic-not-a-login'}});
      const workspace = await tx.workspace.create({data:{name:slug,slug}});
      await tx.workspaceMember.create({data:{userId:user.id,workspaceId:workspace.id,role:'OWNER'}});
      return {user,workspace};
    });
    ownerId = fixture.user.id;
    workspaceId = fixture.workspace.id;
    service = new WorkflowService(db as unknown as PrismaService);
  }, 30000);

  afterAll(async () => {
    try {
      if (verified) await db.$transaction(async tx => {
        await tx.workspace.deleteMany({where:{slug}});
        await tx.user.deleteMany({where:{email}});
      });
    } finally { await db?.$disconnect(); }
  }, 30000);

  async function createFixture() {
    const workflow = await service.create(ownerId,{name:'Revision fixture'});
    const version = workflow.versions[0];
    expect(version.status).toBe('DRAFT');
    expect(version.revision).toBe(0);
    return {workflowId:workflow.id,versionId:version.id};
  }

  test('successful saves increment revision and stale clients cannot overwrite the saved graph or historical snapshot', async () => {
    const {workflowId,versionId} = await createFixture();
    const first = await service.updateDefinition(ownerId,workflowId,versionId,{...graph('First'),expectedRevision:0});
    expect(first.revision).toBe(1);
    const history = await db.workflowExecution.create({data:{workflowId,workflowVersionId:versionId,workspaceId,triggeredById:ownerId,status:'COMPLETED',definition:first.definition as Prisma.InputJsonValue}});
    const second = await service.updateDefinition(ownerId,workflowId,versionId,{...graph('Second'),expectedRevision:1});
    expect(second.revision).toBe(2);
    await expect(service.updateDefinition(ownerId,workflowId,versionId,{...graph('Stale'),expectedRevision:1})).rejects.toBeInstanceOf(ConflictException);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject({revision:2,definition:second.definition});
    expect(await db.workflowExecution.findUniqueOrThrow({where:{id:history.id}})).toEqual(history);
    expect((await service.findOne(ownerId,workflowId)).versions[0].revision).toBe(2);
  });

  test('two real concurrent saves after the same revision read have exactly one winner', async () => {
    const {workflowId,versionId} = await createFixture();
    let arrivals = 0;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => {release = resolve;});
    const gated = db.$extends({query:{workflowVersion:{async findFirst({args,query}) {
      const result = await query(args);
      if (args.where?.id === versionId && arrivals < 2) {
        arrivals++;
        if (arrivals === 2) release();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {await Promise.race([barrier,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Revision barrier timed out.')),5000);})]);}
        finally {if (timer !== undefined) clearTimeout(timer);}
      }
      return result;
    }}}});
    const competing = new WorkflowService(gated as unknown as PrismaService);
    const outcomes = await Promise.allSettled([
      competing.updateDefinition(ownerId,workflowId,versionId,{...graph('A'),expectedRevision:0}),
      competing.updateDefinition(ownerId,workflowId,versionId,{...graph('B'),expectedRevision:0}),
    ]);
    expect(arrivals).toBe(2);
    const winners=outcomes.filter(result=>result.status==='fulfilled');
    const losers=outcomes.filter(result=>result.status==='rejected');
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    if(winners[0].status!=='fulfilled'||losers[0].status!=='rejected') throw new Error('Unexpected outcomes.');
    expect(losers[0].reason).toBeInstanceOf(ConflictException);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject({revision:1,definition:winners[0].value.definition});
  }, 15000);

  test('atomic status predicate rejects a save that began before publication', async () => {
    const {workflowId,versionId} = await createFixture();
    const before=await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}});
    let transitioned=false;
    const gated=db.$extends({query:{workflowVersion:{async update({args,query}) {
      if (args.where.id===versionId&&!transitioned) {
        transitioned=true;
        // Synthetic transition only: publication service is not implemented yet.
        await db.workflowVersion.update({where:{id:versionId},data:{status:'PUBLISHED',publishedAt:new Date()}});
      }
      return query(args);
    }}}});
    const competing=new WorkflowService(gated as unknown as PrismaService);
    await expect(competing.updateDefinition(ownerId,workflowId,versionId,{...graph('Late'),expectedRevision:0})).rejects.toBeInstanceOf(ConflictException);
    expect(transitioned).toBe(true);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject({status:'PUBLISHED',revision:0,definition:before.definition});
  });

  test('database rejects a second draft but permits multiple published versions', async () => {
    const {workflowId,versionId} = await createFixture();
    const data={workflowId,createdById:ownerId,version:2,definition:{nodes:[],edges:[]}};
    await expect(db.workflowVersion.create({data})).rejects.toMatchObject({code:'P2002'});
    await db.workflowVersion.update({where:{id:versionId},data:{status:'PUBLISHED',publishedAt:new Date()}});
    const second=await db.workflowVersion.create({data});
    await db.workflowVersion.update({where:{id:second.id},data:{status:'PUBLISHED',publishedAt:new Date()}});
    const third=await db.workflowVersion.create({data:{...data,version:3}});
    expect(third.revision).toBe(0);
    expect(await db.workflowVersion.count({where:{workflowId,status:'PUBLISHED'}})).toBe(2);
    expect(await db.workflowVersion.count({where:{workflowId,status:'DRAFT'}})).toBe(1);
  });

  const validGraph = (label: string) => ({nodes: [
    {id:'start',type:'start',position:{x:0,y:0},data:{label}},
    {id:'end',type:'end',position:{x:100,y:0},data:{label:'End'}},
  ],edges:[{id:'edge',source:'start',target:'end',type:'smoothstep',sourceHandle:null,targetHandle:null}]});
  async function savedFixture(label='Published fixture') {
    const fixture=await createFixture();
    const saved=await service.updateDefinition(ownerId,fixture.workflowId,fixture.versionId,{...validGraph(label),expectedRevision:0});
    return {...fixture,saved};
  }

  test('publishes exactly the saved revision without modifying historical rows or definition', async () => {
    const {workflowId,versionId,saved}=await savedFixture();
    const history=await db.workflowExecution.create({data:{workflowId,workflowVersionId:versionId,workspaceId,triggeredById:ownerId,status:'COMPLETED',definition:saved.definition as Prisma.InputJsonValue}});
    const published=await service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1});
    expect(published).toMatchObject({status:'PUBLISHED',revision:1,definition:saved.definition,version:1,publishedAt:expect.any(Date)});
    await expect(service.updateDefinition(ownerId,workflowId,versionId,{...validGraph('Late'),expectedRevision:1})).rejects.toBeInstanceOf(ConflictException);
    await expect(service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1})).rejects.toBeInstanceOf(ConflictException);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject(published);
    expect(await db.workflowExecution.findUniqueOrThrow({where:{id:history.id}})).toEqual(history);
  });

  test('rejects stale publication and incomplete graph without changing state', async () => {
    const {workflowId,versionId}=await createFixture();
    await expect(service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:0})).rejects.toBeInstanceOf(BadRequestException);
    await service.updateDefinition(ownerId,workflowId,versionId,{...validGraph('Saved'),expectedRevision:0});
    await expect(service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:0})).rejects.toBeInstanceOf(ConflictException);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject({status:'DRAFT',revision:1,publishedAt:null});
  });

  test('concurrent save after publication read cannot be overwritten by publication', async () => {
    const {workflowId,versionId}=await savedFixture();
    let changed=false;
    const gated=db.$extends({query:{workflowVersion:{async findFirst({args,query}) {
      const result=await query(args);
      if(args.where?.id===versionId&&!changed){changed=true;await service.updateDefinition(ownerId,workflowId,versionId,{...validGraph('Newer'),expectedRevision:1});}
      return result;
    }}}});
    await expect(new WorkflowService(gated as unknown as PrismaService).publishVersion(ownerId,workflowId,versionId,{expectedRevision:1})).rejects.toBeInstanceOf(ConflictException);
    expect(changed).toBe(true);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject({status:'DRAFT',revision:2,publishedAt:null});
  });

  test('copy assigns next number and revision zero; restores historical source without changing publications', async () => {
    const {workflowId,versionId}=await savedFixture('Original');
    await expect(service.createDraft(ownerId,workflowId,{sourceVersionId:versionId})).rejects.toBeInstanceOf(ConflictException);
    const first=await service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1});
    const second=await service.createDraft(ownerId,workflowId,{sourceVersionId:versionId});
    expect(second).toMatchObject({version:2,status:'DRAFT',revision:0,publishedAt:null,definition:first.definition});
    await expect(service.createDraft(ownerId,workflowId,{sourceVersionId:versionId})).rejects.toBeInstanceOf(ConflictException);
    await service.updateDefinition(ownerId,workflowId,second.id,{...validGraph('Second'),expectedRevision:0});
    await service.publishVersion(ownerId,workflowId,second.id,{expectedRevision:1});
    const third=await service.createDraft(ownerId,workflowId,{sourceVersionId:versionId});
    expect(third).toMatchObject({version:3,status:'DRAFT',revision:0,definition:first.definition});
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject(first);
  });

  test('two concurrent draft copies create exactly one draft', async () => {
    const {workflowId,versionId}=await savedFixture();
    await service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1});
    const outcomes=await Promise.allSettled([service.createDraft(ownerId,workflowId,{sourceVersionId:versionId}),service.createDraft(ownerId,workflowId,{sourceVersionId:versionId})]);
    expect(outcomes.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    const rejected=outcomes.find(x=>x.status==='rejected');
    expect(rejected?.reason).toBeInstanceOf(ConflictException);
    expect(await db.workflowVersion.count({where:{workflowId,status:'DRAFT'}})).toBe(1);
    expect(await db.workflowVersion.count({where:{workflowId}})).toBe(2);
  });

  test('version IDs from a different workflow cannot be published or copied', async () => {
    const first=await savedFixture();
    const second=await savedFixture();
    await expect(service.publishVersion(ownerId,first.workflowId,second.versionId,{expectedRevision:1})).rejects.toBeInstanceOf(NotFoundException);
    await service.publishVersion(ownerId,second.workflowId,second.versionId,{expectedRevision:1});
    await expect(service.createDraft(ownerId,first.workflowId,{sourceVersionId:second.versionId})).rejects.toBeInstanceOf(NotFoundException);
  });

  test('deletion protects published and executed drafts while allowing unused drafts', async () => {
    const published=await savedFixture();
    await service.publishVersion(ownerId,published.workflowId,published.versionId,{expectedRevision:1});
    await expect(service.remove(ownerId,published.workflowId)).rejects.toBeInstanceOf(ConflictException);
    const executed=await savedFixture();
    const history=await db.workflowExecution.create({data:{workflowId:executed.workflowId,workflowVersionId:executed.versionId,workspaceId,triggeredById:ownerId,status:'COMPLETED',definition:executed.saved.definition as Prisma.InputJsonValue}});
    await expect(service.remove(ownerId,executed.workflowId)).rejects.toBeInstanceOf(ConflictException);
    expect(await db.workflowExecution.findUniqueOrThrow({where:{id:history.id}})).toEqual(history);
    const unused=await createFixture();
    await expect(service.remove(ownerId,unused.workflowId)).resolves.toEqual({message:'Workflow deleted successfully.'});
    expect(await db.workflowVersion.findUnique({where:{id:unused.versionId}})).toBeNull();
  });

  test('concurrent publication and deletion cannot both succeed', async () => {
    const {workflowId,versionId}=await savedFixture();
    const outcomes=await Promise.allSettled([service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1}),service.remove(ownerId,workflowId)]);
    expect(outcomes.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    const persisted=await db.workflowVersion.findUnique({where:{id:versionId}});
    if(outcomes[0].status==='fulfilled') expect(persisted?.status).toBe('PUBLISHED');
    else expect(persisted).toBeNull();
  });

  test('concurrent execution insert and deletion cannot both succeed or detach history', async () => {
    const {workflowId,versionId,saved}=await savedFixture();
    const outcomes=await Promise.allSettled([
      db.workflowExecution.create({data:{workflowId,workflowVersionId:versionId,workspaceId,triggeredById:ownerId,status:'COMPLETED',definition:saved.definition as Prisma.InputJsonValue}}),
      service.remove(ownerId,workflowId),
    ]);
    expect(outcomes.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    if(outcomes[0].status==='fulfilled') expect(await db.workflowExecution.findUniqueOrThrow({where:{id:outcomes[0].value.id}})).toEqual(outcomes[0].value);
    else expect(await db.workflow.findUnique({where:{id:workflowId}})).toBeNull();
  });
  async function httpFixture(path: string) {
    const fixture=await createFixture();
    const api=await db.api.create({data:{name:'Synthetic publication API',baseUrl:'https://example.test',workspaceId,createdById:ownerId}});
    const endpoint=await db.apiEndpoint.create({data:{apiId:api.id,name:'Read product',method:'GET',path}});
    const graph=(requestConfig: Record<string,unknown>)=>({nodes:[
      ...validGraph('HTTP fixture').nodes,
      {id:'http',type:'httpRequest',position:{x:50,y:0},data:{apiId:api.id,endpointId:endpoint.id,requestConfig}},
    ],edges:[{id:'start-http',source:'start',target:'http'},{id:'http-end',source:'http',target:'end'}]});
    return {...fixture,api,endpoint,graph};
  }

  test('publication rejects incomplete HTTP parameters and changed registry metadata without rewriting saved graph', async () => {
    const {workflowId,versionId,endpoint,graph}=await httpFixture('/products/:id');
    await service.updateDefinition(ownerId,workflowId,versionId,{...graph({}),expectedRevision:0});
    await expect(service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1})).rejects.toBeInstanceOf(BadRequestException);
    const saved=await service.updateDefinition(ownerId,workflowId,versionId,{...graph({pathParameters:{id:'7'}}),expectedRevision:1});
    await db.apiEndpoint.update({where:{id:endpoint.id},data:{name:'Updated name'}});
    await expect(service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:2})).rejects.toBeInstanceOf(ConflictException);
    expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject(saved);
    const resaved=await service.updateDefinition(ownerId,workflowId,versionId,{...graph({pathParameters:{id:'7'}}),expectedRevision:2});
    expect(await service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:3})).toMatchObject({status:'PUBLISHED',definition:resaved.definition});
  });

  test('foreign workspace membership cannot publish, copy or delete another workspace workflow', async () => {
    const {workflowId,versionId}=await savedFixture();
    const otherEmail=`foreign-${suffix}@example.test`;
    const otherSlug=`foreign-${suffix}`;
    const other=await db.$transaction(async tx=>{
      const user=await tx.user.create({data:{email:otherEmail,name:'Foreign fixture',passwordHash:'synthetic-not-a-login'}});
      const workspace=await tx.workspace.create({data:{name:otherSlug,slug:otherSlug}});
      await tx.workspaceMember.create({data:{userId:user.id,workspaceId:workspace.id,role:'OWNER'}});
      return {user,workspace};
    });
    try {
      await expect(service.publishVersion(other.user.id,workflowId,versionId,{expectedRevision:1})).rejects.toBeInstanceOf(NotFoundException);
      await service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1});
      await expect(service.createDraft(other.user.id,workflowId,{sourceVersionId:versionId})).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(other.user.id,workflowId)).rejects.toBeInstanceOf(NotFoundException);
    } finally {
      await db.$transaction(async tx=>{await tx.workspace.deleteMany({where:{slug:otherSlug}});await tx.user.deleteMany({where:{email:otherEmail}});});
    }
  });

  test('credential scope and current OWNER role are required for publication and copy', async () => {
    const {workflowId,versionId,api,graph}=await httpFixture('/products');
    const credentialId=randomUUID();
    // Only authorization metadata is used here. Never execute this intentionally unusable test envelope.
    await db.credential.create({data:{id:credentialId,name:'Synthetic metadata only',kind:'bearerToken',workspaceId,apiId:api.id,origin:'https://example.test',encryptedSecret:{synthetic:true}}});
    await service.updateDefinition(ownerId,workflowId,versionId,{...graph({credentialReference:{credentialId}}),expectedRevision:0});
    const setRole=(role:'MEMBER'|'OWNER')=>db.workspaceMember.updateMany({where:{userId:ownerId,workspaceId},data:{role}});
    try {
      await setRole('MEMBER');
      await expect(service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1})).rejects.toBeInstanceOf(ForbiddenException);
      await setRole('OWNER');
      const published=await service.publishVersion(ownerId,workflowId,versionId,{expectedRevision:1});
      await setRole('MEMBER');
      await expect(service.createDraft(ownerId,workflowId,{sourceVersionId:versionId})).rejects.toBeInstanceOf(ForbiddenException);
      await setRole('OWNER');
      await db.credential.delete({where:{id:credentialId}});
      await expect(service.createDraft(ownerId,workflowId,{sourceVersionId:versionId})).rejects.toBeInstanceOf(BadRequestException);
      expect(await db.workflowVersion.findUniqueOrThrow({where:{id:versionId}})).toMatchObject(published);
    } finally {await setRole('OWNER');}
  });
});
