const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../v2.js'),'utf8');
const code=source.slice(source.indexOf('const V2PreparedGroupStatus='),source.indexOf('/* V2 adapter:'));
const {create}=vm.runInNewContext(code+'\nV2PreparedGroupStatus');
const snapshot=(eventId,groupNo)=>({identity:{eventId,groupNo},meta:{group_finished:false},group:[]});
const member=(group_no,group_finished)=>({group_no,group_finished});
test('stale local sessions for finished groups are not resumable and their markers are persisted',async()=>{
 const snapshots=[snapshot('today',1),snapshot('today',2),snapshot('today',3)],marked=[];
 const service=create({fetchGroups:async()=>({groups:[member(1,true),member(2,false),member(3,true)]}),recordFinished:async(id,no)=>marked.push([id,no])});
 const result=await service.verify(snapshots);
 assert.deepEqual(Array.from(result.snapshots,s=>s.identity.groupNo),[2]);assert.deepEqual(marked,[['today',1],['today',3]]);
 assert.equal(result.unavailable,false);
});
test('a forced foreground refresh removes a group which finished on another device; cache cannot bypass the refresh',async()=>{
 let finished=false,calls=0;const marked=[];const s=snapshot('today',2);
 const service=create({fetchGroups:async()=>{calls++;return {groups:[member(2,finished)]};},recordFinished:async(id,no)=>marked.push([id,no])});
 assert.equal((await service.verify([s])).snapshots.length,1);
 finished=true;assert.equal((await service.verify([s])).snapshots.length,1);
 assert.equal((await service.verify([s],true)).snapshots.length,0);assert.equal(calls,2);
 assert.deepEqual(marked,[['today',2]]);
});
test('a failed refresh invalidates prior successful cache; unknown/removed groups are not resumable or permanently marked',async()=>{
 let mode=0;const marked=[];const s=snapshot('today',1);
 const service=create({fetchGroups:async()=>{if(mode===1)throw Error('network');return {groups:mode===0?[member(1,false)]:[member(2,false)]};},recordFinished:async(...a)=>marked.push(a)});
 assert.equal((await service.verify([s])).snapshots.length,1);mode=1;
 let r=await service.verify([s],true);assert.equal(r.snapshots.length,0);assert.equal(r.unavailable,true);
 r=await service.verify([s]);assert.equal(r.snapshots.length,0);assert.equal(r.unavailable,true);
 mode=2;r=await service.verify([s],true);assert.equal(r.snapshots.length,0);assert.equal(r.unavailable,false);assert.equal(marked.length,0);
});
test('concurrent foreground checks share one request; snapshot scopes remain separate by round',async()=>{
 let calls=0,resolve;const pending=new Promise(r=>resolve=r),marked=[];
 const service=create({fetchGroups:id=>{calls++;return id==='today'?pending:Promise.resolve({groups:[member(1,false)]});},recordFinished:async(...a)=>marked.push(a)});
 const candidates=[snapshot('today',1),snapshot('last',1)],a=service.verify(candidates,true),b=service.verify(candidates,true);
 resolve({groups:[member(1,true),member(1,true)]});
 for(const r of await Promise.all([a,b]))assert.deepEqual(Array.from(r.snapshots,s=>s.identity.eventId),['last']);
 assert.equal(calls,2);assert.deepEqual(marked,[['today',1]]);
});
test('missing completion fields are unverified, not implicitly unfinished',async()=>{
 const service=create({fetchGroups:async()=>({groups:[{group_no:1}]}),recordFinished:async()=>assert.fail('unexpected finish')});
 const r=await service.verify([snapshot('today',1)]);
 assert.equal(r.unavailable,true);assert.equal(r.snapshots.length,0);
});
