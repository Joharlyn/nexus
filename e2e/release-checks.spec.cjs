const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const api = 'http://localhost:3001';
const origin = 'http://localhost:3000';
const headers = { Origin: origin, 'X-Nexus-Session': '1' };
const mock = 'http://127.0.0.1:4100';
async function session(request) {
  const account = { name:'Release QA', email:`release-${randomUUID()}@example.com`, workspaceName:'Release fixture', password:'Synthetic-Release-2026!' };
  const registration = await request.post(api+'/auth/register',{headers,data:account});
  expect(registration.status()).toBe(201);
  const login = await request.post(api+'/auth/session',{headers,data:{email:account.email,password:account.password}});
  expect(login.status()).toBe(204);
  const profile = await request.get(api+'/auth/me',{headers});
  expect(profile.status()).toBe(200);
  return account;
}

test('release security: live headers, origin checks, sanitized validation and login rate limiting',async({request,page})=>{
  const anonymous=await request.get(api+'/auth/me',{headers});
  expect(anonymous.status()).toBe(401);
  const h=anonymous.headers();
  expect(h['cache-control']).toBe('no-store');
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-powered-by']).toBeUndefined();
  const web=await page.request.get(origin+'/login');
  expect(web.status()).toBe(200);
  expect(web.headers()['x-frame-options']).toBe('DENY');
  expect(web.headers()['x-content-type-options']).toBe('nosniff');
  expect(web.headers()['referrer-policy']).toBe('no-referrer');
  const hostile='https://untrusted.example';
  const preflight=await request.fetch(api+'/apis',{method:'OPTIONS',headers:{Origin:hostile,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'x-nexus-session,content-type'}});
  expect([200,204,403]).toContain(preflight.status());
  expect(preflight.headers()['access-control-allow-origin']).not.toBe(hostile);
  expect(preflight.headers()['access-control-allow-origin']).not.toBe('*');
  await session(request);
  const wrongOrigin=await request.post(api+'/apis',{headers:{...headers,Origin:hostile},data:{name:'Forbidden fixture',baseUrl:mock}});
  expect(wrongOrigin.status()).toBe(403);
  const marker='synthetic-validation-'+randomUUID();
  const invalid=await request.post(api+'/apis',{headers,data:{name:'Invalid fixture',baseUrl:mock,[marker]:marker}});
  expect(invalid.status()).toBe(400);
  expect(await invalid.text()).not.toContain(marker);
  const list=await request.get(api+'/apis',{headers});
  expect(list.status()).toBe(200); expect(await list.json()).toEqual([]);
  const email=`rate-${randomUUID()}@example.com`;
  for(let i=0;i<10;i++) {
    const r=await request.post(api+'/auth/login',{headers,data:{email,password:'Synthetic-invalid-2026!'}});
    expect(r.status(),`invalid login ${i+1}`).toBe(401);
  }
  const limited=await request.post(api+'/auth/login',{headers,data:{email,password:'Synthetic-invalid-2026!'}});
  expect(limited.status()).toBe(429);
  expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
});

function percentile(values,p){const ordered=[...values].sort((a,b)=>a-b);return ordered[Math.ceil(ordered.length*p)-1];}
test('release performance: bounded authenticated analytics read benchmark',async({request})=>{
  await session(request);
  const route=api+'/observability/summary?range=90d';
  async function read(){const start=performance.now(); const r=await request.get(route,{headers,timeout:15000}); expect(r.status()).toBe(200);const data=await r.json();expect(data.range).toBe('90d');expect(data.executions.total).toBe(0);expect(data.dailyActivity).toHaveLength(90);await r.dispose();return performance.now()-start;}
  for(let i=0;i<3;i++) await read();
  for(const concurrency of [1,5,10]){
    const samples=[]; const started=performance.now();
    for(let i=0;i<30;i+=concurrency) samples.push(...await Promise.all(Array.from({length:concurrency},()=>read())));
    const elapsed=performance.now()-started;
    const result={route:'/observability/summary?range=90d',workspace:'empty isolated fixture',requests:samples.length,concurrency,errors:0,meanMs:+(samples.reduce((a,b)=>a+b,0)/samples.length).toFixed(2),p50Ms:+percentile(samples,.5).toFixed(2),p95Ms:+percentile(samples,.95).toFixed(2),maxMs:+Math.max(...samples).toFixed(2),requestsPerSecond:+(1000*samples.length/elapsed).toFixed(2)};
    console.log('NEXUS_PERFORMANCE '+JSON.stringify(result));
  }
});

async function noOverflow(page, label){await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth),{message:`Horizontal document overflow: ${label}`}).toBeLessThanOrEqual(1);}
async function canvasSample(canvas){return canvas.evaluate(c=>{const sample=document.createElement('canvas');sample.width=96;sample.height=64;sample.getContext('2d').drawImage(c,0,0,96,64);return sample.toDataURL();});}
async function animatedCanvas(page, selector){const canvas=page.locator(selector);await expect(canvas).toBeAttached();await expect(canvas).toHaveAttribute('aria-hidden','true');await expect.poll(()=>canvas.evaluate(c=>c.width*c.height)).toBeGreaterThan(1000);const first=await canvasSample(canvas);await expect.poll(()=>canvasSample(canvas)).not.toBe(first);await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(200);const still=await canvasSample(canvas);await page.waitForTimeout(350);expect(await canvasSample(canvas)).toBe(still);}

test('release accessibility smoke: narrow layout, keyboard dialogs and reduced motion',async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/login');
  const signature=page.locator('.nexus-signature');
  await expect(signature).toHaveAttribute('data-live','true');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(signature).toHaveAttribute('data-fallback','true');
  await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
  await expect(page.locator('.nexus-signature-canvas')).toBeHidden();
  await session(page.request);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await animatedCanvas(page,'.nexus-dashboard-particles');
  await page.setViewportSize({width:390,height:844});
  await noOverflow(page,'Dashboard 390px');
  for(const [name,path] of [['APIs','apis'],['Credentials','credentials'],['Workflows','workflows'],['Executions','executions']]){
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name,exact:true}).click();
    await expect(page).toHaveURL(origin+'/'+path);
    await expect(page.getByRole('heading',{name,exact:true,level:1})).toBeVisible();
    await noOverflow(page,`${name} 390px`);
  }
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'APIs',exact:true}).click();
  await expect(page).toHaveURL(origin+'/apis');
  const open=page.getByRole('button',{name:'+ Register API',exact:true});
  await expect(open).toBeEnabled(); await open.focus(); await page.keyboard.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Register API'});
  await expect(dialog).toBeVisible();
  await expect.poll(()=>dialog.evaluate(d=>d.contains(document.activeElement))).toBe(true);
  await noOverflow(page,'Register API dialog 390px');
  await page.keyboard.press('Escape'); await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await page.locator('aside details summary').click();
  await page.getByRole('link',{name:'Account settings',exact:true}).click();
  await expect(page).toHaveURL(/\/settings\?/);
  await expect(page.getByLabel('Account name',{exact:true})).toBeVisible();
  await noOverflow(page,'Settings 390px');
  await page.setViewportSize({width:1280,height:800});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await animatedCanvas(page,'.nexus-settings-particles');
  await page.keyboard.press('Escape'); await expect(page).toHaveURL(origin+'/apis');
  await page.setViewportSize({width:768,height:1024}); await noOverflow(page,'APIs 768px');
  console.log('NEXUS_ACCESSIBILITY_SMOKE narrow navigation, keyboard modal and motion checks passed');
});
