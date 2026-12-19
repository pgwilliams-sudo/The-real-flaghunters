const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {harness}=require('./harness.cjs'),id='v2-event';
const create=(h,date='2026-12-19')=>h.post({action:'createEvent',credential:h.admin,date,tee:'White'}).event_id;
const issues=h=>h.post({action:'adminRoundIssues',credential:h.admin}).issues;
const finish=(h,groupNo)=>h.post({action:'completeGroup',credential:groupNo===1?h.group:h.group2,eventId:id,groupNo});
const complete=(h,groupNo)=>{
 for(let hole=1;hole<=18;hole++){
   const r=h.save({credential:groupNo===1?h.group:h.group2,hole,scores:Array.from({length:4},(_,i)=>({playerId:'p'+(4*(groupNo-1)+i+1),status:'scored',gross:4,expectedRevision:0}))});
   assert.equal(r.ok,true,r.error);
 }
};
test('admin defaults come from each latest played round, signed confirmed V2 index, legacy historical value or roster',()=>{
 const h=harness(),g=h.sheets.get('Groups').rows,e=h.sheets.get('Events').rows,s=h.sheets.get('Scores').rows;
 const confirm=h.post({action:'confirmGroupHandicaps',credential:h.group,eventId:id,groupNo:1,handicaps:[-0.3,0,2.5,3.5].map((handicap_index,i)=>({player_id:'p'+(i+1),handicap_index}))});
 assert.equal(confirm.ok,true,confirm.error);
 assert.equal(h.save({scores:[{playerId:'p1',status:'scored',gross:4,expectedRevision:0},{playerId:'p2',status:'scored',gross:4,expectedRevision:0}]}).ok,true);
 g.push(['legacy-event',1,'p3',12,true,1,6.3,true],['legacy-event',1,'p1',10,false,1,9.4,true]);
 s.push(['legacy-event','p3',1,4,3,3,false,false,false,'2025-01-01'],['legacy-event','p1',1,4,3,3,false,false,false,'2025-01-01']);
 const abandoned=create(h,'2026-12-18');
 g.push([abandoned,1,'p1',30,true,1,30,false]);
 e.push(['future','2027-01-01','Brickendon Grange','White','complete',true]);g.push(['future',1,'p1',30,true,1,30,true]);s.push(['future','p1',1,4,3,3,false,false,false,'2027-01-01']);
 const target=create(h);const before=JSON.stringify([...h.sheets].map(([k,v])=>[k,v.rows]));h.clearFault();
 const r=h.post({action:'adminSetupPlayers',credential:h.admin,eventId:target});assert.equal(r.ok,true,r.error);
 const players=Object.fromEntries(r.players.map(p=>[p.player_id,p]));
 assert.equal(players.p1.handicap_index,-0.3);assert.equal(players.p2.handicap_index,0);
 assert.equal(players.p3.handicap_index,6.3);assert.equal(players.p4.handicap_index,4); // confirmed but never scored, fallback
 assert.equal(players.p5.handicap_index,5);assert.equal(players.p1.handicap_date,'2026-11-02');
 assert.equal(h.writes,0);assert.equal(JSON.stringify([...h.sheets].map(([k,v])=>[k,v.rows])),before);
 assert.equal(h.post({action:'adminSetupPlayers',credential:h.group,eventId:target}).ok,false);
});
test('admin issue list is read-only and excludes abandoned setups and locked historical rounds',()=>{
 const h=harness(),abandoned=create(h);
 assert.equal(h.post({action:'adminRoundIssues',credential:h.group}).ok,false);
 h.clearFault();let r=issues(h);assert.equal(h.writes,0);assert.equal(r.length,1);assert.equal(r[0].event_id,id);assert.equal(r[0].reveal_ready,false);
 complete(h,1);assert.equal(finish(h,1).revealed,false);r=issues(h);assert.equal(r[0].finished_count,1);
 complete(h,2);
 // Reproduce completed pre-V2.1 state (no durable reveal marker).
 h.ctx.groupStatusSheet().appendRow([id,2,new Date()]);h.ctx.checkEventCompletion(id);
 r=issues(h);assert.equal(r[0].reveal_ready,true);
 assert.equal(h.post({action:'revealResults',credential:h.admin,eventId:id}).ok,true);
 assert.equal(issues(h).length,0);assert.equal(h.ctx.v2Meta(abandoned).locked,false);
});
test('finished group is immutable before global reveal; another group still plays; accepted request retry is read-only',()=>{
 const h=harness();complete(h,1);const op=crypto.randomUUID(),request={action:'saveHoleScores',eventId:id,hole:1,operationId:op,scores:[{playerId:'p1',status:'scored',gross:5,expectedRevision:1,reason:'Before finish'}]};
 const original=h.post({...request,credential:h.group});assert.equal(original.ok,true,original.error);
 const first=finish(h,1);assert.equal(first.revealed,false);
 assert.equal(h.ctx.v2Meta(id).locked,false);
 const groups=h.ctx.doGet({parameter:{action:'groups',eventId:id}}).groups;
 assert.ok(groups.filter(p=>p.group_no===1).every(p=>p.group_finished));assert.ok(groups.filter(p=>p.group_no===2).every(p=>!p.group_finished));
 const before=JSON.stringify(h.ctx.getScores(id));const revision=JSON.stringify(h.sheets.get('ScoreHistory').rows);
 assert.match(h.post({action:'openGroup',eventId:id,groupNo:1,pin:h.groupPin}).error,/Group scores are permanently locked/);
 assert.match(h.post({action:'verifyGroupCredential',eventId:id,groupNo:1,credential:h.group}).error,/Group scores are permanently locked/);
 for(const credential of [h.group,h.admin])assert.match(h.post({...request,credential,operationId:crypto.randomUUID(),scores:[{playerId:'p1',status:'scored',gross:6,expectedRevision:2,reason:'Late correction'}]}).error,/Group scores are permanently locked/);
 assert.equal(h.post({...request,credential:h.group}).ok,true);
 const review=h.post({...request,action:'reviewOperation',operationId:crypto.randomUUID(),groupNo:1,credential:h.group});assert.equal(review.meta.group_finished,true);
 assert.equal(h.post({...request,action:'operationStatus',groupNo:1,credential:h.group}).state,'COMMITTED');
 const late={...request,operationId:crypto.randomUUID(),groupNo:1,scores:[{playerId:'p1',status:'scored',gross:6,expectedRevision:2,reason:'Late offline correction'}]};
 const recovery=h.post({action:'resolveOperation',credential:h.group,original:late,choice:'local',resolutionId:crypto.randomUUID(),reviewed:[{playerId:'p1',revision:2}],replacement:late});
 assert.match(recovery.error,/Group scores are permanently locked/);

 assert.match(h.post({action:'confirmGroupHandicaps',eventId:id,groupNo:1,credential:h.group,handicaps:[]}).error,/Group scores are permanently locked/);
 assert.match(h.post({action:'updatePinLeader',eventId:id,groupNo:1,credential:h.group,hole:3}).error,/Group scores are permanently locked/);
 assert.equal(JSON.stringify(h.ctx.getScores(id)),before);assert.equal(JSON.stringify(h.sheets.get('ScoreHistory').rows),revision);
 assert.equal(h.ctx.doGet({parameter:{action:'scorecard',eventId:id,playerId:'p1'}}).scorecard.holes.length,15);
 complete(h,2);assert.equal(finish(h,2).revealed,true);assert.equal(issues(h).length,0);
});
