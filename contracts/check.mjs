// Offline contract checks. These do not test your team's decision logic or AWS.
import assert from 'node:assert/strict';
import {mock,base,load,modes} from './mock.mjs';
import { once } from 'node:events';
const actions={
  before:['HYBRID','HYBRID'],after:['GO_FOR_CLASS','HYBRID'],late:['GO_FOR_CLASS','HYBRID'],
  'test-yes':['GO_FOR_TEST'],'test-no':['HYBRID'],'test-unknown':['CHECK_TIMETABLE']
};
const ids=new Set();
for (const key of ['S14','S18','S20']){
  const doc=load('notices/'+key);
  for(const c of doc.clauses){
    assert.equal(c.approved,undefined);
    assert(!ids.has(c.id)); ids.add(c.id);
    assert.equal(c.schoolId,doc.schoolId);
    assert.equal(load('evidence')[c.id].url,doc.sourceUrl);
    assert.equal(c.issued,doc.issued);
  }
}
assert.deepEqual(load('responses/after'),load('responses/late'));
assert.deepEqual(load('responses/after').children.map(c=>c.pickupTime),[null,null]);
assert.equal(load('responses/after').children[0].exam.newDate,'2026-01-22');
assert.equal(load('responses/before').children[0].exam.value,'DATE_PENDING');
let checked=0;
for (const mode of modes){
  const server=mock(mode);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const root='http://127.0.0.1:'+server.address().port+base;
    const post=(route,body)=>fetch(root+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    for(const key of mode==='test'?['test-yes','test-no','test-unknown']:[mode]){
      const req=load('requests/'+(mode==='test'?key:'family'));
      const reply=await post('/plans/resolve',req);
      assert.equal(reply.status,200);
      const actual=await reply.json();
      assert.deepEqual(actual,load('responses/'+key));
      assert.deepEqual(actual.children.map(c=>c.action),actions[key]);
      const referenced=new Set(actual.children.flatMap(c=>Object.values(c).flatMap(f=>f?.evidence||[])));
      assert(referenced.size>0);
      for(const id of referenced){
        assert(ids.has(id));
        const e=await fetch(root+'/revisions/'+actual.revision+'/evidence/'+id);
        assert.equal(e.status,200);
        assert.deepEqual(await e.json(),load('evidence')[id]);checked++;
      }
      console.log('PASS '+key+' | '+actions[key].join(' + '));
    }
    assert.equal((await post('/plans/resolve',{})).status,422);
    assert.equal((await post('/notices/S20/publish',{})).status,404);
  }finally{server.close();server.closeAllConnections?.()}
}
console.log('Checked '+ids.size+' draft clauses, '+checked+' evidence lookups and 6 sample plans. No cloud calls.');
