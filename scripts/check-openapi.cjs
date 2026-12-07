// Dependency-free inventory and internal reference validation, not a full OpenAPI linter.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const spec = JSON.parse(fs.readFileSync(path.join(root,'docs/openapi.json'),'utf8'));
const methods = new Set(['get','post','patch','delete','put']);
function files(dir) { return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]); }
const actual = new Map();
for (const file of files(path.join(root,'apps/api/src')).filter(f=>f.endsWith('controller.ts'))) {
  const src=fs.readFileSync(file,'utf8');
  const base=src.match(/@Controller\(\s*(?:'([^']*)')?\s*\)/);
  assert(base,`Unrecognized controller: ${file}`);
  const matches=[...src.matchAll(/@(Get|Post|Patch|Delete|Put)\(\s*(?:'([^']*)'\s*,?)?\s*\)/g)];
  assert(matches.length,`No recognized routes: ${file}`);
  for (const m of matches) {
    const route='/'+[base[1],m[2]].filter(Boolean).join('/').replace(/:(\w+)/g,'{$1}');
    const key=m[1].toLowerCase()+' '+route;
    assert(!actual.has(key),`Duplicate controller operation: ${key}`);
    actual.set(key,file);
  }
}
const documented=new Set(), ids=new Set();
for (const [route,ops] of Object.entries(spec.paths)) for(const [method,op] of Object.entries(ops)) {
  assert(methods.has(method),`Unexpected operation key: ${method}`);
  const key=method+' '+route;
  documented.add(key); assert(actual.has(key),`Unknown operation: ${key}`);
  assert(op.operationId&&!ids.has(op.operationId),`Missing or duplicate operationId: ${key}`); ids.add(op.operationId);
  assert(Object.keys(op.responses).some(code=>/^2\d\d$/.test(code)),`Missing successful response: ${key}`);
  for(const p of route.matchAll(/\{([^}]+)\}/g)) assert(op.parameters?.some(x=>x.in==='path'&&x.name===p[1]&&x.required===true),`Missing path parameter: ${key} ${p[1]}`);
  for(const requirement of op.security??[]) for(const name of Object.keys(requirement)) assert(Object.hasOwn(spec.components.securitySchemes,name),`Unknown security scheme: ${name}`);
  if(op.responses['204']) assert(!op.responses['204'].content,`204 must not have content: ${key}`);
}
assert.deepEqual([...documented].sort(),[...actual.keys()].sort());
function visit(value) {
  if(!value || typeof value!=='object')return;
  if(Object.hasOwn(value,'$ref')) {
    assert(value.$ref.startsWith('#/'), 'Only local references are permitted');
    const found=value.$ref.slice(2).split('/').reduce((obj,key)=>obj?.[key.replace(/~1/g,'/').replace(/~0/g,'~')],spec);
    assert(found!==undefined,`Unresolved reference: ${value.$ref}`);
  }
  for(const child of Object.values(value))visit(child);
}
visit(spec);
console.log(`OPENAPI INVENTORY PASSED: ${documented.size} operations, ${Object.keys(spec.paths).length} paths, ${Object.keys(spec.components.schemas).length} schemas.`);
