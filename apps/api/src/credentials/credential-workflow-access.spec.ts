import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { assertWorkflowCredentialAccess } from './credential-workflow-access';
const owner = { workspaceId: 'ws_1', role: 'OWNER' };
const node = { type: 'httpRequest', data: { apiId: 'api_1', baseUrl: 'https://example.test', requestConfig: {credentialReference:{credentialId:'cred_1'}} } };
const metadata = {id:'cred_1', workspaceId:'ws_1', apiId:'api_1',origin:'https://example.test'};
function fixture(row: unknown = metadata, api: unknown = {id:'api_1',baseUrl:'https://example.test'}) {
 const queries: unknown[] = [];
 const db = {api:{findFirst:async (q:unknown)=>{queries.push(q);return api;}},credential:{findFirst:async(q:unknown)=>{queries.push(q);return row;}}};
 return {db:db as unknown as PrismaService,queries};
}
describe('workflow credential authorization',()=>{
 it('legacy requests do not query credential tables',async()=>{await assertWorkflowCredentialAccess({} as PrismaService,owner,[{type:'httpRequest',data:{}}]);});
 it('authorizes exact scope using metadata only',async()=>{const f=fixture();await assertWorkflowCredentialAccess(f.db,owner,[node]);expect(f.queries).toHaveLength(2);expect(f.queries[1]).toMatchObject({where:{workspaceId:'ws_1',id:'cred_1'}});expect((f.queries[1] as {select:object}).select).not.toHaveProperty('encryptedSecret');});
 it('rejects MEMBER before querying',async()=>{const f=fixture();await expect(assertWorkflowCredentialAccess(f.db,{...owner,role:'MEMBER'},[node])).rejects.toBeInstanceOf(ForbiddenException);expect(f.queries).toHaveLength(0);});
 it('rejects missing or mismatched credential and stale registry origin',async()=>{for(const f of [fixture(null),fixture({...metadata,workspaceId:'ws_2'}),fixture({...metadata,apiId:'api_2'}),fixture({...metadata,origin:'https://other.test'}),fixture(metadata,{id:'api_1',baseUrl:'https://other.test'})]) await expect(assertWorkflowCredentialAccess(f.db,owner,[node])).rejects.toBeInstanceOf(BadRequestException);});
 it('rejects malformed references without querying',async()=>{const f=fixture();await expect(assertWorkflowCredentialAccess(f.db,owner,[{...node,data:{...node.data,requestConfig:{credentialReference:{credentialId:'cred_1',token:'synthetic'}}}}])).rejects.toBeInstanceOf(BadRequestException);expect(f.queries).toHaveLength(0);});
 it('sanitizes storage failures',async()=>{const db={api:{findFirst:async()=>{throw Error('synthetic-secret');}}} as unknown as PrismaService;await expect(assertWorkflowCredentialAccess(db,owner,[node])).rejects.toBeInstanceOf(ServiceUnavailableException);await expect(assertWorkflowCredentialAccess(db,owner,[node])).rejects.not.toThrow('synthetic-secret');});
});
