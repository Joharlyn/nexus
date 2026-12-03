import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { importCredentialMasterKey } from '@nexus/execution-engine/credential-encryption';
import { openStoredCredential } from '@nexus/execution-engine/credential-persistence';
import type { PrismaService } from '../prisma/prisma.service';
import { CredentialsService } from './credentials.service';

const token = 'synthetic-test-token-123';
const input = { name: 'Test credential', apiId: 'api_1', secret: { kind: 'bearerToken', token } };
const api = { id: 'api_1', workspaceId: 'ws_1', baseUrl: 'https://example.test/v1' };
const now = new Date('2026-01-01T00:00:00Z');

function fixture() {
  // This mock deliberately over-returns row fields: public service projection
  // must still exclude ciphertext and revision. Repository select is tested separately.
  const rows = new Map<string, any>();
  const calls: Array<{ action: string; args: any }> = [];
  const settings = { role: 'OWNER', workspaceId: 'ws_1', member: true, api: { ...api }, conflict: false, fail: false };
  const record = (action: string, args: any) => {
    calls.push({ action, args });
    if (settings.fail) throw new Error('Raw DB error: ' + token);
  };
  const matches = (row: any, where: any) => Object.entries(where).every(([k, v]) => row[k] === v);
  const db = {
    workspaceMember: { findFirst: async (args: any) => {
      record('membership', args);
      return settings.member ? { role: settings.role, workspaceId: settings.workspaceId } : null;
    } },
    api: { findFirst: async (args: any) => {
      record('api', args);
      return matches(settings.api, args.where) ? { ...settings.api } : null;
    } },
    credential: {
      create: async (args: any) => {
        record('create', args);
        const row = { ...args.data, revision: 1, createdAt: now, updatedAt: now };
        rows.set(row.id, row); return { ...row };
      },
      findMany: async (args: any) => {
        record('list', args); return [...rows.values()].filter(row => matches(row, args.where));
      },
      findFirst: async (args: any) => {
        record('find', args); return [...rows.values()].find(row => matches(row, args.where)) ?? null;
      },
      updateMany: async (args: any) => {
        record('replace', args);
        const row = [...rows.values()].find(row => matches(row, args.where));
        if (!row || settings.conflict) return { count: 0 };
        row.encryptedSecret = args.data.encryptedSecret;
        row.revision += args.data.revision.increment;
        return { count: 1 };
      },
      deleteMany: async (args: any) => {
        record('delete', args);
        const row = [...rows.values()].find(row => matches(row, args.where));
        if (!row) return { count: 0 };
        rows.delete(row.id); return { count: 1 };
      },
    },
  };
  return { service: new CredentialsService(db as unknown as PrismaService), calls, rows, settings };
}

async function rejectsStatus(promise: Promise<unknown>, status: number) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpException);
    assert.equal(error.getStatus(), status);
    assert.ok(!JSON.stringify(error.getResponse()).includes(token));
    return true;
  });
}

const envKeys = ['NEXUS_CREDENTIAL_MASTER_KEY', 'NODE_ENV', 'NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP'] as const;
let previous: Record<string, string | undefined>;
beforeEach(() => {
  previous = Object.fromEntries(envKeys.map(k => [k, process.env[k]]));
  process.env.NEXUS_CREDENTIAL_MASTER_KEY = randomBytes(32).toString('base64');
  process.env.NODE_ENV = 'test';
  delete process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP;
});
afterEach(() => {
  for (const k of envKeys) {
    if (previous[k] === undefined) delete process.env[k];
    else process.env[k] = previous[k];
  }
});

describe('CredentialsService', () => {
  it('creates encrypted credentials and returns only allowlisted metadata', async () => {
    const { service, rows, calls } = fixture();
    const result = await service.create('user_1', input);
    const row = rows.get(result.id);
    assert.equal(result.origin, 'https://example.test');
    assert.equal(result.workspaceId, 'ws_1');
    assert.equal(result.kind, 'bearerToken');
    assert.deepEqual(Object.keys(result).sort(), ['id','name','kind','workspaceId','apiId','origin','createdAt','updatedAt'].sort());
    assert.ok(!JSON.stringify(row).includes(token));
    assert.ok(!JSON.stringify(result).includes(row.encryptedSecret.ciphertext));
    assert.deepEqual(calls[0].args.where, { userId: 'user_1' });
    const key = await importCredentialMasterKey(process.env.NEXUS_CREDENTIAL_MASTER_KEY);
    assert.deepEqual(await openStoredCredential(key, row, { credentialId: row.id, workspaceId: 'ws_1', apiId: 'api_1', destination: api.baseUrl }), input.secret);
  });
  it('supports all three secret kinds without persisting plaintext', async () => {
    const { service, rows } = fixture();
    for (const secret of [{ kind: 'apiKey', headerName: 'x-api-key', value: token }, { kind: 'basicAuth', username: 'test-user', password: token }]) {
      const result = await service.create('user_1', { ...input, secret });
      assert.equal(result.kind, secret.kind);
      assert.ok(!JSON.stringify(rows.get(result.id)).includes(token));
    }
  });
  it('rejects nonowners for every operation before touching credentials', async () => {
    const { service, calls, settings } = fixture(); settings.role = 'MEMBER';
    for (const operation of [() => service.create('user_1', input), () => service.findAll('user_1'), () => service.findOne('user_1','cred_1'), () => service.replaceSecret('user_1','cred_1',input.secret), () => service.remove('user_1','cred_1')]) await rejectsStatus(operation(), 403);
    assert.ok(calls.every(c => c.action === 'membership'));
  });
  it('rejects missing membership and missing user identity', async () => {
    const { service, settings, calls } = fixture(); settings.member = false;
    await rejectsStatus(service.findAll('user_1'), 403);
    await rejectsStatus(service.findAll(''), 403);
    assert.equal(calls.length, 1);
  });
  it('rejects client asserted scope, unknown fields and malformed secrets without echo', async () => {
    const { service, calls } = fixture();
    await rejectsStatus(service.create('user_1', { ...input, workspaceId: 'ws_2' }), 400);
    await rejectsStatus(service.create('user_1', { ...input, [token]: true }), 400);
    await rejectsStatus(service.create('user_1', { ...input, secret: { kind: 'bearerToken', token: token + '\n' } }), 400);
    assert.ok(calls.every(c => c.action === 'membership'));
  });
  it('rejects API IDs outside the workspace for create and filtered list', async () => {
    const { service, settings, calls } = fixture(); settings.api.workspaceId = 'ws_2';
    await rejectsStatus(service.create('user_1', input), 404);
    await rejectsStatus(service.findAll('user_1','api_1'), 404);
    assert.ok(calls.every(c => c.action === 'membership' || c.action === 'api'));
  });
  it('scopes list and detail and does not return ciphertext', async () => {
    const { service, settings, calls } = fixture(); const created = await service.create('user_1',input);
    assert.deepEqual(await service.findAll('user_1','api_1'), [created]);
    assert.deepEqual(await service.findOne('user_1',created.id), created);
    settings.workspaceId = 'ws_2';
    assert.deepEqual(await service.findAll('user_2'), []);
    await rejectsStatus(service.findOne('user_2',created.id),404);
    await rejectsStatus(service.replaceSecret('user_2',created.id,input.secret),404);
    await rejectsStatus(service.remove('user_2',created.id),404);
    assert.ok(calls.some(c=>c.action==='list' && c.args.where.workspaceId==='ws_2'));
  });
  it('rejects invalid credential and API identifiers', async () => {
    const { service } = fixture();
    await rejectsStatus(service.findOne('user_1','bad/id'),400);
    await rejectsStatus(service.findAll('user_1',['api_1','api_2']),400);
    await rejectsStatus(service.remove('user_1',undefined),400);
  });
  it('fails closed with missing or malformed master key but metadata stays available', async () => {
    const { service, calls } = fixture(); const created = await service.create('user_1',input);
    delete process.env.NEXUS_CREDENTIAL_MASTER_KEY;
    assert.deepEqual(await service.findOne('user_1',created.id),created);
    await rejectsStatus(service.create('user_1',input),503);
    await rejectsStatus(service.replaceSecret('user_1',created.id,input.secret),503);
    process.env.NEXUS_CREDENTIAL_MASTER_KEY = 'not-a-key';
    await rejectsStatus(service.create('user_1',input),503);
    assert.equal(calls.filter(c=>c.action==='create').length,1);
  });
  it('rejects insecure destinations except exact explicitly enabled local test origin', async () => {
    const { service, settings } = fixture(); settings.api.baseUrl='http://127.0.0.1:4100';
    await rejectsStatus(service.create('user_1',input),400);
    process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP='true';
    assert.equal((await service.create('user_1',input)).origin,'http://127.0.0.1:4100');
    settings.api.baseUrl='http://localhost:4100';
    await rejectsStatus(service.create('user_1',input),400);
    process.env.NODE_ENV='production';
    await rejectsStatus(service.create('user_1',input),503);
  });
  it('replaces same-kind secret with new nonce and revision without returning it', async () => {
    const { service, rows } = fixture(); const created=await service.create('user_1',input);
    const oldNonce=rows.get(created.id).encryptedSecret.nonce;
    const secret={kind:'bearerToken',token:'synthetic-replacement-token'};
    const result=await service.replaceSecret('user_1',created.id,secret);
    const row=rows.get(created.id);
    assert.deepEqual(result,created);
    assert.equal(row.revision,2); assert.notEqual(row.encryptedSecret.nonce,oldNonce);
    const key=await importCredentialMasterKey(process.env.NEXUS_CREDENTIAL_MASTER_KEY);
    assert.deepEqual(await openStoredCredential(key,row,{credentialId:row.id,workspaceId:row.workspaceId,apiId:row.apiId,destination:api.baseUrl}),secret);
    assert.ok(!JSON.stringify(result).includes(secret.token));
  });
  it('refuses changed kind or changed destination without writing', async () => {
    const { service, settings, calls }=fixture(); const created=await service.create('user_1',input);
    await rejectsStatus(service.replaceSecret('user_1',created.id,{kind:'basicAuth',username:'u',password:'p'}),400);
    settings.api.baseUrl='https://other.example.test';
    await rejectsStatus(service.replaceSecret('user_1',created.id,input.secret),409);
    assert.ok(!calls.some(c=>c.action==='replace'));
  });
  it('refuses replacement with a different master key', async () => {
    const { service, calls }=fixture(); const created=await service.create('user_1',input);
    process.env.NEXUS_CREDENTIAL_MASTER_KEY=randomBytes(32).toString('base64');
    await rejectsStatus(service.replaceSecret('user_1',created.id,input.secret),503);
    assert.ok(!calls.some(c=>c.action==='replace'));
  });
  it('returns conflict on stale revision without overwriting', async () => {
    const { service, settings, rows }=fixture(); const created=await service.create('user_1',input);
    settings.conflict=true; const old=rows.get(created.id).encryptedSecret;
    await rejectsStatus(service.replaceSecret('user_1',created.id,input.secret),409);
    assert.equal(rows.get(created.id).encryptedSecret,old);
  });
  it('deletes only scoped records and does not need a master key', async () => {
    const { service, rows }=fixture(); const created=await service.create('user_1',input);
    delete process.env.NEXUS_CREDENTIAL_MASTER_KEY;
    await service.remove('user_1',created.id); assert.equal(rows.size,0);
    await rejectsStatus(service.remove('user_1',created.id),404);
  });
  it('does not expose raw database errors', async () => {
    const { service, settings }=fixture(); settings.fail=true;
    await rejectsStatus(service.create('user_1',input),503);
  });
});
