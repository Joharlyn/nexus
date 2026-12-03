const test = require('node:test');
const assert = require('node:assert/strict');
const { isPublicAddress, planOutboundDestination, readOutboundPolicy, validateResolvedAddresses, OutboundPolicyError } = require('../dist/outbound-network-policy.js');
const policy = readOutboundPolicy('production', undefined);
const local = readOutboundPolicy('development', 'true');
const deny = (url, config = policy) => assert.throws(() => planOutboundDestination(url, config), OutboundPolicyError);

test('public IPv4 addresses and boundary ranges are classified', () => {
  for (const address of ['8.8.8.8','1.1.1.1','100.63.255.255','100.128.0.0','172.15.255.255','172.32.0.0']) assert.equal(isPublicAddress(address), true, address);
});
test('private, special-use IPv4 and platform service addresses are blocked', () => {
  for (const address of ['0.1.2.3','10.0.0.1','100.64.0.0','100.127.255.255','127.0.0.1','169.254.169.254','172.16.0.0','172.31.255.255','192.0.0.9','192.0.2.1','192.88.99.1','192.168.1.1','198.18.0.1','198.19.255.255','198.51.100.1','203.0.113.1','224.0.0.1','240.0.0.1','255.255.255.255','168.63.129.16']) assert.equal(isPublicAddress(address), false, address);
});
test('public global unicast IPv6 is allowed', () => {
  for (const address of ['2001:4860:4860::8888','2606:4700:4700::1111','2a00:1450::1']) assert.equal(isPublicAddress(address), true, address);
});
test('IPv6 local, mapped, transition, reserved and documentation ranges are blocked', () => {
  for (const address of ['::','::1','::ffff:127.0.0.1','::ffff:8.8.8.8','64:ff9b::808:808','fc00::1','fd00::1','fe80::1','fe80::1%eth0','fec0::1','ff02::1','2001::1','2001:db8::1','2002:808:808::1','3fff::1','4000::1']) assert.equal(isPublicAddress(address), false, address);
});
test('invalid or nonliteral addresses fail closed', () => {
  for (const address of [null,undefined,1,'','localhost','8.8.8','008.008.008.008',' 8.8.8.8','[::1]']) assert.equal(isPublicAddress(address), false);
});
test('public DNS destination is only a plan, not a connection authorization', () => {
  assert.deepEqual(planOutboundDestination('https://dummyjson.com/products?limit=3', policy), { url:'https://dummyjson.com/products?limit=3', hostname:'dummyjson.com', port:443, kind:'public-dns' });
  assert.equal(planOutboundDestination('http://api.example.com:8080/v1', policy).port,8080);
});
test('public literals retain explicit family and canonical address', () => {
  assert.deepEqual(planOutboundDestination('https://8.8.8.8/',policy).literal,{address:'8.8.8.8',family:4});
  assert.deepEqual(planOutboundDestination('https://[2606:4700:4700::1111]/',policy).literal,{address:'2606:4700:4700::1111',family:6});
});
test('URL normalization cannot make restricted numeric aliases acceptable', () => {
  for (const url of ['http://127.1/','http://2130706433/','http://0x7f000001/','http://0177.0.0.1/','http://[::ffff:7f00:1]/','http://[::1]/','http://0x08080808/']) deny(url);
});
test('invalid schemes, userinfo, fragments, whitespace and ambiguous hosts are denied', () => {
  for (const url of ['file:///etc/passwd','ftp://example.com/','https://user:pass@example.com/','https://@example.com/','https://example.com/#x','https://example.com/#',' https://example.com/','https://example.com/a b','https://example.com\\x','http://%65xample.com/','http://example.com:0/','http://example.com:65536/','http://[fe80::1%25eth0]/']) deny(url);
});
test('local and reserved DNS names are denied before resolution', () => {
  for (const host of ['localhost','redis','foo.localhost','db.internal','service.local','home.arpa','a.home.arpa','a.test','a.invalid','a.example','a.onion','a.lan','a.corp','example.com.','a..com','-x.com']) deny('http://'+host+'/');
});
test('local mock requires explicit nonproduction configuration and exact authority', () => {
  deny('http://127.0.0.1:4100/');
  assert.equal(planOutboundDestination('http://127.0.0.1:4100/success/run',local).kind,'local-mock');
  for (const url of ['http://127.1:4100/','http://localhost:4100/','http://127.0.0.1:4101/','https://127.0.0.1:4100/','http://127.0.0.1:04100/']) deny(url,local);
  for (const env of ['production',undefined,'staging']) assert.throws(()=>readOutboundPolicy(env,'true'));
  assert.throws(()=>readOutboundPolicy('development','yes'));
  assert.equal(readOutboundPolicy('test','true').allowLocalMock,true);
  assert.equal(readOutboundPolicy('development','false').allowLocalMock,false);
});
test('all resolver addresses must be public and valid, with a bounded immutable result', () => {
  const publicRecords=[{address:'8.8.8.8',family:4},{address:'2606:4700:4700::1111',family:6}];
  const accepted=validateResolvedAddresses(publicRecords);
  assert.deepEqual(accepted,publicRecords); assert.ok(Object.isFrozen(accepted)); assert.ok(Object.isFrozen(accepted[0]));
  publicRecords[0].address='127.0.0.1'; assert.equal(accepted[0].address,'8.8.8.8');
  for (const records of [null,[],Array(65).fill({address:'8.8.8.8',family:4}),[...publicRecords],[{address:'8.8.8.8',family:6}],[{address:'::1',family:6}],[{address:'8.8.8.8',family:'4'}],[null]]) assert.throws(()=>validateResolvedAddresses(records),OutboundPolicyError);
});
