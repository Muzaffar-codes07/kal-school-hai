// Optional, read-only contract probe. Use only your own authorised test API.
// Select the scenario that you have already set up on the target.
// Example: node probe.mjs after http://127.0.0.1:4174
import assert from 'node:assert/strict';
import {base,load} from './mock.mjs';
const [, , scenario, origin]=process.argv;
if (!['before','after','late','test-yes','test-no','test-unknown'].includes(scenario)||!origin)
  throw Error('Usage: node probe.mjs <scenario> <test API base URL including any stage>');
const u=new URL(origin);
if (!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)
  throw Error('Use a test API URL without credentials, search or fragment.');
const root=origin.replace(/\/+$/,'')+base;
async function getJson(path,body) {
  const res=await fetch(root+path,{redirect:'error',signal:AbortSignal.timeout(9000),
    ...(body?{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}:{})});
  assert.equal(res.status,200,'Expected 200 from '+path+', received '+res.status);
  if(res.headers.get('x-demo-mode')) console.log('Demo mode', res.headers.get('x-demo-mode'));
  return res.json();
}
const expected=load('responses/'+scenario);
const body=load('requests/'+(scenario.startsWith('test-')?scenario:'family'));
const actual=await getJson('/plans/resolve',body);
assert.equal(actual.schoolId,expected.schoolId);
assert.equal(actual.day,expected.day);
assert(Number.isInteger(actual.revision)&&actual.revision>0);
assert.equal(actual.children.length,expected.children.length);
const ids=new Set();
for(const c of expected.children){
 const a=actual.children.find(x=>x.ref===c.ref);
 assert(a,'Missing child '+c.ref);
 for(const k of ['action','reason','pickupTime'])assert.equal(a[k],c[k],c.ref+' / '+k);
 for(const part of ['lessons','exam','transport','request','onlineAttendance','restriction']){
  for(const key of Object.keys(c[part])){
   if(key==='evidence')continue;
   assert.deepEqual(a[part][key],c[part][key],c.ref+' / '+part+' / '+key);
  }
  assert.deepEqual([...a[part].evidence].sort(),[...c[part].evidence].sort(),part+' evidence');
  for(const id of a[part].evidence)ids.add(id);
 }
}
for(const id of ids){
 const e=await getJson('/revisions/'+actual.revision+'/evidence/'+encodeURIComponent(id));
 assert.equal(e.clauseId,id);assert.equal(e.page,1);assert.equal(e.url,load('evidence')[id].url);
}
console.log('PASS '+scenario+', revision '+actual.revision+', '+ids.size+' supporting links. Confirm the data source and write tests separately.');
