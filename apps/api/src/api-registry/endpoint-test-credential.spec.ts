import { randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { importCredentialMasterKey } from '@nexus/execution-engine/credential-encryption';
import { prepareCredentialInsert } from '@nexus/execution-engine/credential-persistence';
import type { PrismaService } from '../prisma/prisma.service';
import { resolveEndpointTestCredential, type EndpointCredentialScope } from './endpoint-test-credential';
import { EndpointTestService } from './endpoint-test.service';

const secret = {kind:'bearerToken',token:'synthetic-credential-test-123'} as const;
async function fixture() {
  const env = {NODE_ENV:'test',NEXUS_CREDENTIAL_MASTER_KEY:randomBytes(32).toString('base64')};
  const key = await importCredentialMasterKey(env.NEXUS_CREDENTIAL_MASTER_KEY);
  const api = {id:'api-a',workspaceId:'ws-a',baseUrl:'https://example.com'};
  const insert = await prepareCredentialInsert(key,'ws-a',api,{name:'Synthetic',apiId:'api-a',secret});
  const row = {...insert,createdAt:new Date(),updatedAt:new Date()};
  const scope: EndpointCredentialScope = {userId:'user-a',workspaceId:'ws-a',apiId:'api-a',endpointId:'ep-a',credentialId:row.id,
    baseUrl:api.baseUrl,destination:api.baseUrl+'/products/7',method:'GET',path:'/products/:id'};
  const prisma = {credential:{findFirst:jest.fn(async()=>row)},
    workspaceMember:{findFirst:jest.fn(async()=>({workspaceId:'ws-a',role:'OWNER'}))},
    apiEndpoint:{findFirst:jest.fn(async()=>({method:'GET',path:scope.path,requestConfig:{pathParameters:{id:'7'}},api:{baseUrl:api.baseUrl}}))}};
  return {env,row,scope,prisma,db:prisma as unknown as PrismaService};
}

describe('Standalone endpoint credential authorization',()=>{
  test('decrypts the actual bound encrypted record and rechecks owner, API, origin and endpoint in one query',async()=>{
    const {env,scope,prisma,db}=await fixture();
    expect(await resolveEndpointTestCredential(db,scope,env)).toEqual(secret);
    expect(prisma.credential.findFirst).toHaveBeenCalledWith({where:{id:scope.credentialId,workspaceId:'ws-a',apiId:'api-a',origin:'https://example.com',
      api:{id:'api-a',workspaceId:'ws-a',baseUrl:'https://example.com',workspace:{memberships:{some:{userId:'user-a',role:'OWNER'}}},
        endpoints:{some:{id:'ep-a',method:'GET',path:'/products/:id'}}}},
      select:{id:true,name:true,kind:true,workspaceId:true,apiId:true,origin:true,encryptedSecret:true,createdAt:true,updatedAt:true}});
  });
  test('denies absent or mismatched rows without decrypting another credential',async()=>{
    const {env,scope,row,prisma,db}=await fixture();
    prisma.credential.findFirst.mockResolvedValueOnce(null as never);
    await expect(resolveEndpointTestCredential(db,scope,env)).rejects.toBeInstanceOf(NotFoundException);
    for (const mismatch of [{workspaceId:'other'},{apiId:'other'},{origin:'https://example.net'},{id:'other'}]) {
      prisma.credential.findFirst.mockResolvedValueOnce({...row,...mismatch});
      await expect(resolveEndpointTestCredential(db,scope,env)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });
  test('rejects origin drift and plain HTTP before credential lookup; local flag cannot be enabled in production',async()=>{
    const {env,scope,prisma,db}=await fixture();
    for (const destination of ['https://example.com:444/path','https://example.net/path','http://example.com/path','http://127.0.0.1:4100/test']) {
      await expect(resolveEndpointTestCredential(db,{...scope,destination},env)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(resolveEndpointTestCredential(db,scope,{...env,NODE_ENV:'production',NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP:'true'})).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.credential.findFirst).not.toHaveBeenCalled();
  });
  test('missing key, wrong key, corrupt envelope and raw storage exception fail closed',async()=>{
    const {env,scope,row,prisma,db}=await fixture();
    await expect(resolveEndpointTestCredential(db,scope,{})).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(resolveEndpointTestCredential(db,scope,{...env,NEXUS_CREDENTIAL_MASTER_KEY:randomBytes(32).toString('base64')})).rejects.toBeInstanceOf(ServiceUnavailableException);
    prisma.credential.findFirst.mockResolvedValueOnce({...row,encryptedSecret:{...row.encryptedSecret,tag:'bad'}});
    await expect(resolveEndpointTestCredential(db,scope,env)).rejects.toBeInstanceOf(ServiceUnavailableException);
    prisma.credential.findFirst.mockRejectedValueOnce(new Error(secret.token));
    await expect(resolveEndpointTestCredential(db,scope,env)).rejects.toThrow('Credential storage is unavailable.');
  });
  test('MEMBER may test a public endpoint but cannot select a credential or trigger lookup',async()=>{
    const {scope,prisma,db}=await fixture();
    prisma.workspaceMember.findFirst.mockResolvedValue({workspaceId:'ws-a',role:'MEMBER'});
    const transport=jest.fn(async()=>new Response('ok'));
    const service=new EndpointTestService(db,transport);
    await expect(service.test(scope.userId,scope.apiId,scope.endpointId,{credentialId:scope.credentialId})).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.credential.findFirst).not.toHaveBeenCalled();expect(transport).not.toHaveBeenCalled();
    await expect(service.test(scope.userId,scope.apiId,scope.endpointId,{})).resolves.toMatchObject({outcome:'HTTP_RESPONSE'});
    expect(transport).toHaveBeenCalledTimes(1);
  });
  test('service sends a selected credential only after authorization; denied lookup never sends and releases admission',async()=>{
    const {env,scope,prisma,db}=await fixture();
    const previous=process.env.NEXUS_CREDENTIAL_MASTER_KEY;
    const previousFlag=process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP;
    process.env.NEXUS_CREDENTIAL_MASTER_KEY=env.NEXUS_CREDENTIAL_MASTER_KEY;
    delete process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP;
    const transport=jest.fn(async(_url:string,init:RequestInit)=>{
      const header=new Headers(init.headers).get('authorization');
      expect(header).toBe('Bearer '+secret.token);
      return new Response(header,{headers:{'content-type':'text/plain'}});
    });
    try {
      const service=new EndpointTestService(db,transport);
      prisma.credential.findFirst.mockResolvedValueOnce(null as never);
      await expect(service.test(scope.userId,scope.apiId,scope.endpointId,{credentialId:scope.credentialId})).rejects.toBeInstanceOf(NotFoundException);
      expect(transport).not.toHaveBeenCalled();
      const result=await service.test(scope.userId,scope.apiId,scope.endpointId,{credentialId:scope.credentialId});
      expect(result).toMatchObject({outcome:'HTTP_RESPONSE',bodyKind:'omitted',body:null});
      expect(transport).toHaveBeenCalledTimes(1);
    } finally {
      if(previous===undefined) delete process.env.NEXUS_CREDENTIAL_MASTER_KEY;else process.env.NEXUS_CREDENTIAL_MASTER_KEY=previous;
      if(previousFlag===undefined) delete process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP;else process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP=previousFlag;
    }
  });
});
