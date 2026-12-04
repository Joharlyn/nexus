import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { EndpointTestService } from './endpoint-test.service';

const row = {method:'GET',path:'/products/:id',requestConfig:{pathParameters:{id:'7'}},api:{baseUrl:'https://example.com'}};
function fixture() {
  const prisma = {workspaceMember:{findFirst:jest.fn(async () => ({workspaceId:'workspace-a',role:'OWNER'}))},
    apiEndpoint:{findFirst:jest.fn(async () => ({...row}))}};
  const transport = jest.fn(async (_url: string, _init: RequestInit) => new Response('ok',{headers:{'content-type':'text/plain'}}));
  const service = new EndpointTestService(prisma as unknown as PrismaService,transport);
  return {prisma,transport,service};
}

describe('Authorized standalone endpoint testing', () => {
  test('reads only scoped registered metadata, uses stored defaults and does not require a write or queue', async () => {
    const {service,prisma,transport} = fixture();
    expect(await service.test('user-a','api-a','ep-a',{})).toMatchObject({outcome:'HTTP_RESPONSE',status:200,body:'ok'});
    expect(prisma.workspaceMember.findFirst).toHaveBeenCalledWith({where:{userId:'user-a'},select:{workspaceId:true,role:true}});
    expect(prisma.apiEndpoint.findFirst).toHaveBeenCalledWith({where:{id:'ep-a',apiId:'api-a',api:{workspaceId:'workspace-a',workspace:{memberships:{some:{userId:'user-a'}}}}},select:{method:true,path:true,requestConfig:true,api:{select:{baseUrl:true}}}});
    expect(transport.mock.calls[0]![0]).toBe('https://example.com/products/7');
  });

  test('temporary config replaces saved values, without mutating defaults or supplying a destination', async () => {
    const {service,transport} = fixture();
    await service.test('user-a','api-a','ep-a',{requestConfig:{pathParameters:{id:'9'}}});
    await service.test('user-a','api-a','ep-a',{});
    expect(transport.mock.calls.map(call=>call[0])).toEqual(['https://example.com/products/9','https://example.com/products/7']);
  });

  test('missing workspace or inaccessible endpoint fails before transport', async () => {
    const {service,prisma,transport} = fixture();
    prisma.workspaceMember.findFirst.mockResolvedValueOnce(null as never);
    await expect(service.test('user-a','api-a','ep-a',{})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.apiEndpoint.findFirst).not.toHaveBeenCalled();
    prisma.apiEndpoint.findFirst.mockResolvedValueOnce(null as never);
    await expect(service.test('user-a','api-b','ep-b',{})).rejects.toBeInstanceOf(NotFoundException);
    expect(transport).not.toHaveBeenCalled();
  });

  test('mutation needs explicit confirmation; uses registered method and body', async () => {
    const {service,prisma,transport} = fixture();
    const post = {...row,method:'POST'};
    prisma.apiEndpoint.findFirst.mockResolvedValueOnce(post).mockResolvedValueOnce(post);
    await expect(service.test('user-a','api-a','ep-a',{})).rejects.toBeInstanceOf(BadRequestException);
    expect(transport).not.toHaveBeenCalled();
    await service.test('user-a','api-a','ep-a',{confirmMutation:true,requestConfig:{pathParameters:{id:'7'},body:{value:1}}});
    expect(transport.mock.calls[0]![1]).toMatchObject({method:'POST',body:'{"value":1}'});
  });

  test('rejects null, unsupported input, invalid credential selection and incomplete request before transport', async () => {
    const {service,transport} = fixture();
    for (const input of [{requestConfig:null},{method:'GET'},{credentialId:null},{credentialId:'invalid id'},{confirmMutation:'true'},{requestConfig:{}}]) {
      await expect(service.test('user-a','api-a','ep-a',input as never)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(transport).not.toHaveBeenCalled();
  });

  test('holds admission during network operation; rejects duplicate and excess workspace request then releases', async () => {
    const {service,transport} = fixture();
    let entered!: () => void;
    const bothEntered = new Promise<void>(resolve=>{entered=resolve;});
    let finish!: () => void;
    const gate = new Promise<void>(resolve=>{finish=resolve;});
    let count=0;
    transport.mockImplementation(async () => {if(++count===2) entered();await gate;return new Response('ok');});
    const first = service.test('a','api-a','ep-a',{}), second = service.test('b','api-a','ep-a',{});
    try {
      await bothEntered;
      await expect(service.test('a','api-a','ep-a',{})).rejects.toMatchObject({status:429});
      await expect(service.test('c','api-a','ep-a',{})).rejects.toMatchObject({status:429});
      expect(transport).toHaveBeenCalledTimes(2);
    } finally {finish();await Promise.all([first,second]);}
    await expect(service.test('c','api-a','ep-a',{})).resolves.toMatchObject({outcome:'HTTP_RESPONSE'});
  });

  test('database errors and transport failures release capacity', async () => {
    const {service,prisma,transport} = fixture();
    prisma.apiEndpoint.findFirst.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(service.test('a','api-a','ep-a',{})).rejects.toThrow();
    transport.mockRejectedValueOnce(new Error('synthetic-secret'));
    await expect(service.test('a','api-a','ep-a',{})).resolves.toMatchObject({outcome:'TRANSPORT_ERROR',body:null});
    await expect(service.test('a','api-a','ep-a',{})).resolves.toMatchObject({outcome:'HTTP_RESPONSE'});
  });
});
