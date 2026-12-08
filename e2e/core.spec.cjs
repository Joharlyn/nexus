const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const api = 'http://localhost:3001';
const headers = { Origin:'http://localhost:3000', 'X-Nexus-Session':'1' };
const mock = 'http://127.0.0.1:4100';
const password = 'Synthetic-E2E-2026!';
const user = () => ({ name:'Nexus E2E '+randomUUID().slice(0,8), email:`e2e-${randomUUID()}@example.com`, workspaceName:'E2E workspace', password });
async function registerUI(page, account) {
  await page.goto('/register');
  await page.getByLabel('Full name',{exact:true}).fill(account.name);
  await page.getByLabel('Email',{exact:true}).fill(account.email);
  await page.getByLabel('Workspace name',{exact:true}).fill(account.workspaceName);
  await page.getByLabel('Password',{exact:true}).fill(account.password);
  await page.getByLabel('Confirm password',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Account created'})).toBeVisible();
  await page.getByRole('link',{name:'Continue to sign in'}).click();
  await expect(page).toHaveURL(/\/login$/);
}
async function signIn(page, account) {
  await page.getByLabel('Email',{exact:true}).fill(account.email);
  await page.getByLabel('Password',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await expect(page.getByText(account.workspaceName,{exact:true}).first()).toBeVisible();
}
async function accountUI(page) { const a=user(); await registerUI(page,a); await signIn(page,a); return a; }
async function nav(page,name) {
  const link=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name,exact:true});
  const href=await link.getAttribute('href');
  expect(href).toMatch(/^\/[a-z]+$/);
  await link.click();
  await expect(page).toHaveURL(new URL(href,'http://localhost:3000').href);
}
async function openResource(page,collection,name,id) {
  const link=page.getByRole('link').filter({has:page.getByRole('heading',{name,exact:true,level:3})});
  const href=`/${collection}/${encodeURIComponent(id)}`;
  await expect(link).toHaveAttribute('href',href);
  await link.click();
  await expect(page).toHaveURL(new URL(href,'http://localhost:3000').href);
  await expect(page.getByRole('heading',{name,exact:true,level:1})).toBeVisible();
}
async function createdResource(page,collection,submit) {
  const responsePromise=page.waitForResponse(r=>r.url()===`${api}/${collection}` && r.request().method()==='POST');
  const [response]=await Promise.all([responsePromise,submit.click()]);
  expect(response.status(),`POST /${collection}`).toBe(201);
  const resource=await response.json();
  expect(resource.id).toMatch(/^[a-zA-Z0-9_-]+$/);
  return resource;
}
async function read(page, route) {
  const r=await page.request.get(api+route,{headers}); expect(r.status(),`GET ${route}`).toBe(200); return r.json();
}
async function createApi(page,name) {
  await nav(page,'APIs');
  await page.getByRole('button',{name:'+ Register API',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Register API'});
  await dialog.getByLabel('Name',{exact:true}).fill(name);
  await dialog.getByLabel('Base URL',{exact:true}).fill(mock);
  const created=await createdResource(page,'apis',dialog.getByRole('button',{name:'Register API',exact:true}));
  expect(created.name).toBe(name);
  await expect(dialog).toBeHidden();
  await openResource(page,'apis',name,created.id);
  const saved=await read(page,`/apis/${created.id}`);
  expect(saved.id).toBe(created.id); expect(saved.name).toBe(name);
  return created.id;
}
async function endpoint(page) {
  await page.getByPlaceholder('Get Products',{exact:true}).fill('E2E products');
  await page.getByPlaceholder('/products',{exact:true}).fill('/products');
  await page.getByRole('button',{name:'Add endpoint',exact:true}).click();
  await expect(page.getByRole('heading',{name:'E2E products',exact:true})).toBeVisible();
}
async function countHits(request) { const r=await request.get(mock+'/__qa_count'); expect(r.ok()).toBeTruthy(); return (await r.json()).hits; }

test('registration, session protection, settings validation and logout',async({page,context})=>{
  await page.goto('/dashboard'); await expect(page).toHaveURL(/\/login$/);
  const a=await accountUI(page);
  const session=(await context.cookies(api)).find(c=>c.name==='nexus_session');
  expect(Boolean(session?.httpOnly && session.sameSite==='Strict')).toBeTruthy();
  expect(await page.evaluate(()=>document.cookie.includes('nexus_session='))).toBe(false);
  expect(await page.evaluate(()=>localStorage.getItem('nexus_access_token'))).toBeNull();
  await page.reload(); await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await nav(page,'APIs'); await expect(page.getByRole('heading',{name:'APIs',exact:true})).toBeVisible();
  await page.locator('aside details summary').click();
  await page.getByRole('link',{name:'Account settings'}).click(); await expect(page).toHaveURL(/\/settings\?/);
  const field=page.getByLabel('Account name',{exact:true}), save=page.getByRole('button',{name:'Save name',exact:true});
  await expect(save).toBeDisabled(); await field.fill('x'); await expect(save).toBeDisabled();
  const renamed=a.name+' Updated'; await field.fill(renamed); await expect(save).toBeEnabled(); await save.click();
  await expect(page.getByText('Name updated.',{exact:true})).toBeVisible(); await expect(save).toBeDisabled();
  await page.getByRole('button',{name:'Close settings'}).click(); await expect(page).toHaveURL(/\/apis$/);
  await expect(page.getByRole('heading',{name:'APIs',exact:true})).toBeVisible();
  await page.locator('aside details summary').click(); await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page).toHaveURL(/\/login$/); await page.goto('/dashboard'); await expect(page).toHaveURL(/\/login$/);
  expect((await context.cookies(api)).some(c=>c.name==='nexus_session')).toBe(false);
});

test('API dialogs, real endpoint test, credential secrecy and workspace isolation',async({page,browser,request})=>{
  await accountUI(page);
  const name='E2E API', id=await createApi(page,name);
  await page.getByRole('button',{name:'Edit API',exact:true}).click();
  const edit=page.getByRole('dialog',{name:'Edit API'});
  await edit.getByLabel('Name',{exact:true}).fill('Cancelled name');
  await edit.getByRole('button',{name:'Cancel',exact:true}).click(); await expect(edit).toBeHidden();
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Edit API',exact:true}).click();
  await edit.getByLabel('Name',{exact:true}).fill('E2E API updated');
  await edit.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.getByRole('heading',{name:'E2E API updated',exact:true})).toBeVisible();
  await endpoint(page);
  const before=await countHits(request);
  await page.getByRole('button',{name:'Test endpoint',exact:true}).click();
  await page.getByRole('button',{name:'Send test',exact:true}).click();
  const response=page.getByRole('region',{name:'Endpoint response'});
  await expect(response.getByText('HTTP 200',{exact:true})).toBeVisible();
  await expect(response.locator('pre')).toContainText('nexus-e2e'); expect(await countHits(request)).toBe(before+1);
  await nav(page,'Credentials');
  await page.getByRole('button',{name:'+ Create credential',exact:true}).click();
  const credential=page.getByRole('dialog',{name:'Create credential'});
  await credential.getByLabel('Name (not a secret)',{exact:true}).fill('E2E synthetic credential');
  const apiSelect=credential.locator('select[name="apiId"]');
  await expect(apiSelect).toBeVisible();
  await expect(apiSelect.locator(`option[value="${id}"]`)).toHaveText('E2E API updated');
  await apiSelect.selectOption(id);
  await expect(apiSelect).toHaveValue(id);
  const kindSelect=credential.locator('select').filter({has:page.locator('option[value="bearerToken"]')});
  await kindSelect.selectOption('bearerToken');
  await expect(kindSelect).toHaveValue('bearerToken');
  const secret='e2e-only-'+randomUUID();
  await credential.getByLabel('Bearer token (without Bearer prefix)',{exact:true}).fill(secret);
  await credential.getByRole('button',{name:'Create credential',exact:true}).click();
  await expect(page.getByRole('heading',{name:'E2E synthetic credential',exact:true})).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(secret);
  const metadata=await read(page,'/credentials');
  expect(metadata).toEqual([expect.objectContaining({name:'E2E synthetic credential',apiId:id,kind:'bearerToken'})]);
  expect(JSON.stringify(metadata).includes(secret)).toBe(false); expect(JSON.stringify(metadata).includes('encryptedSecret')).toBe(false);
  const other=await browser.newContext();
  try {
    const a=user(); const register=await other.request.post(api+'/auth/register',{headers,data:a}); expect(register.status()).toBe(201);
    const login=await other.request.post(api+'/auth/session',{headers,data:{email:a.email,password:a.password}}); expect(login.status()).toBe(204);
    const denied=await other.request.get(api+'/apis/'+id,{headers}); expect(denied.status()).toBe(404);
    const deniedList=await other.request.get(api+'/credentials',{headers}); expect(deniedList.status()).toBe(200); expect(await deniedList.json()).toEqual([]);
  } finally { await other.close(); }
  const csrf=await page.request.patch(api+'/apis/'+id,{headers:{Origin:'http://localhost:3000'},data:{name:'Must not change'}});
  expect(csrf.status()).toBe(403); expect((await read(page,'/apis/'+id)).name).toBe('E2E API updated');
});

async function center(locator) { await expect(locator).toBeVisible(); const b=await locator.boundingBox(); if(!b) throw new Error('Canvas element unavailable'); return {x:b.x+b.width/2,y:b.y+b.height/2}; }
async function drag(page,a,b) { await page.mouse.move(a.x,a.y); await page.mouse.down(); await page.mouse.move(b.x,b.y,{steps:24}); await page.mouse.up(); }
async function addNode(page,kind,label,x,y) {
  const canvas=page.locator('.nexus-studio-canvas'); await canvas.scrollIntoViewIfNeeded();
  await page.locator('.nexus-studio-palette').getByRole('button',{name:label}).click();
  const node=page.locator('.react-flow__node').filter({has:page.locator('.nexus-node-'+kind)});
  await expect(node).toHaveCount(1); const bounds=await canvas.boundingBox();
  await drag(page,await center(node),{x:bounds.x+bounds.width*x,y:bounds.y+bounds.height*y});
  return node;
}
async function connect(page,source,sh,target,th) { await drag(page,await center(source.locator(`[data-handleid="${sh}"]`)),await center(target.locator(`[data-handleid="${th}"]`))); }
async function confirmAction(page,button,pattern) {
  const confirmation=page.waitForEvent('dialog'); const action=button.click();
  const dialog=await confirmation; const valid=dialog.type()==='confirm' && pattern.test(dialog.message());
  if(valid) await dialog.accept(); else await dialog.dismiss();
  await action; expect(valid).toBe(true);
}
test('directional connections persist, publish, run through worker and update analytics',async({page,request})=>{
  await accountUI(page); const name='E2E workflow service'; const apiId=await createApi(page,name); await endpoint(page);
  const endpoints=await read(page,`/apis/${apiId}/endpoints`); expect(endpoints).toHaveLength(1);
  await nav(page,'Workflows'); await page.getByRole('button',{name:'+ Create workflow',exact:true}).click();
  await page.getByLabel('Name',{exact:true}).fill('E2E directional workflow');
  const workflow=await createdResource(page,'workflows',page.getByRole('button',{name:'Create workflow',exact:true}));
  const id=workflow.id;
  await openResource(page,'workflows','E2E directional workflow',id);
  await expect(page.locator('.nexus-studio-canvas')).toBeVisible();
  const start=await addNode(page,'start',/^Start/,0.20,0.22);
  const http=await addNode(page,'http',/HTTP Request/,0.50,0.49);
  const end=await addNode(page,'end',/^End/,0.75,0.72);
  await http.click(); await page.getByLabel('API',{exact:true}).selectOption(apiId);
  await page.getByLabel('Endpoint',{exact:true}).selectOption(endpoints[0].id);
  await connect(page,start,'out-bottom',http,'in-top');
  await expect(page.getByText('3 nodes · 1 connection',{exact:true})).toBeVisible();
  await connect(page,http,'out-right',end,'in-left');
  await expect(page.getByText('3 nodes · 2 connections',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('button',{name:'Publish saved version',exact:true})).toBeEnabled();
  const stored=await read(page,'/workflows/'+id); const draft=stored.versions.find(v=>v.status==='DRAFT');
  expect(draft.definition.nodes).toHaveLength(3); expect(draft.definition.edges).toHaveLength(2);
  expect(draft.definition.edges.map(e=>[e.sourceHandle,e.targetHandle])).toEqual(expect.arrayContaining([['out-bottom','in-top'],['out-right','in-left']]));
  await page.reload(); await expect(page.getByText('3 nodes · 2 connections',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Validate',exact:true}).click(); await expect(page.getByText('✓ Valid',{exact:true})).toBeVisible();
  await confirmAction(page,page.getByRole('button',{name:'Publish saved version',exact:true}),/^Publish the saved definition/);
  await expect(page.getByText('Published · read only',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Save',exact:true})).toHaveCount(0);
  const before=await countHits(request);
  await confirmAction(page,page.getByRole('button',{name:'Run this workflow',exact:true}),/^Run published version/);
  await expect(page).toHaveURL(/\/executions\/[^/]+$/); const executionId=new URL(page.url()).pathname.split('/').pop();
  await expect.poll(async()=>{const run=await read(page,'/executions/'+executionId); return run.status;},{timeout:30000}).toBe('COMPLETED');
  const run=await read(page,'/executions/'+executionId);
  expect(run.workflowVersionId).toBe(draft.id); expect(run.steps).toHaveLength(3);
  expect(run.steps.every(s=>s.status==='SUCCESS')).toBe(true);
  expect(run.steps.some(s=>s.statusCode===200)).toBe(true); expect(await countHits(request)).toBe(before+1);
  await expect(page.getByText('COMPLETED',{exact:true}).first()).toBeVisible();
  await nav(page,'Dashboard'); await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  for(const range of ['7d','30d','90d']) {
    await page.getByLabel('Analytics period (UTC)').selectOption(range);
    const data=await read(page,'/observability/summary?range='+range);
    expect(data.range).toBe(range); expect(data.executions.total).toBe(1); expect(data.executions.completed).toBe(1);
    expect(data.executions.successRatePct).toBe(100); expect(data.dailyActivity).toHaveLength(parseInt(range,10));
    await expect(page.getByText('Success rate',{exact:true})).toBeVisible();
    await expect(page.getByText(`Period: ${data.window.start.slice(0,10)} to ${data.window.end.slice(0,10)} (UTC)`,{exact:false})).toBeVisible();
  }
});
