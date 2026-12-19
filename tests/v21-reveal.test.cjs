const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');
const id='v2-event',get=(h,action,params={})=>h.ctx.doGet({parameter:{action,eventId:id,...params}});
function scoreAll(h) {
  for(let hole=1;hole<=18;hole++) {
    const r=h.save({credential:h.admin,hole,scores:Array.from({length:8},(_,i)=>({playerId:'p'+(i+1),status:'scored',gross:i+3,expectedRevision:0}))});
    assert.equal(r.ok,true,r.error);
  }
}
function finish(h,groupNo,credential=groupNo===1?h.group:h.group2){return h.post({action:'completeGroup',eventId:id,credential,groupNo});}
function prepared() {
  const h=harness();h.ctx.saveCompetitionRecord(id,{enabled:false,holes:[],pins:{},pairs:[],blindEnabled:true,team234Enabled:false});
  scoreAll(h);assert.equal(finish(h,1).revealed,false);return h;
}
test('all accepted cards alone are not enough; scorer scope and all public result routes retain embargo',()=>{
  const h=harness();scoreAll(h);
  assert.equal(finish(h,2,h.group).ok,false);
  assert.equal(h.post({action:'revealResults',credential:h.group,eventId:id}).ok,false);
  assert.equal(finish(h,1).revealed,false);
  assert.equal(get(h,'scores').scores.length,120);
  assert.equal(get(h,'scorecard',{playerId:'p1'}).scorecard.holes.length,15);
  assert.equal(get(h,'leaderboard').revealed,false);
  assert.equal(get(h,'season').season.length,0);
  assert.equal(finish(h,2).revealed,true);
  assert.equal(get(h,'scores').scores.length,144);
  assert.equal(get(h,'season').season.length,8);
  assert.equal(h.ctx.v2Meta(id).locked,true);
});
test('final finish interrupted at any write is safely retryable, pair draw persisted once, no premature public disclosure',()=>{
  const probe=prepared();probe.clearFault();assert.equal(finish(probe,2).revealed,true);
  const writes=probe.writes;
  for(let n=1;n<=writes;n++)for(const when of ['before','after']) {
    const h=prepared();h.fault(n,when);finish(h,2);h.clearFault();
    const meta=h.ctx.v2Meta(id),before=h.ctx.competitionRecord(id).pairs;
    if(!meta.revealed_at)assert.equal(get(h,'scores').scores.length,120);
    const retry=finish(h,2);assert.equal(retry.ok,true,n+'/'+when+': '+retry.error);assert.equal(retry.revealed,true);
    const draw=get(h,'competitions').blind_pairs;assert.equal(draw.length,4);
    if(before.length)assert.equal(JSON.stringify(draw),JSON.stringify(before));
    assert.equal(h.ctx.getGroupStatus(id).filter(r=>r.group_no===2).length,1);
    assert.equal(get(h,'scores').scores.length,144);
  }
});
test('abandoned active setup does not mask completed round; admin recovery draws and reveals selected completed round',()=>{
  const h=prepared();
  // Reproduce pre-V2.1 outcome: final group had finished; round complete but reveal marker absent.
  h.ctx.groupStatusSheet().appendRow([id,2,new Date()]);
  h.ctx.checkEventCompletion(id);
  const abandoned=h.post({action:'createEvent',credential:h.admin,tee:'White',date:'2026-11-02'}).event_id;
  assert.equal(h.ctx.getCurrentEvent().event_id,id);
  const rounds=get(h,'rounds');assert.equal(rounds.current_event_id,id);
  assert.ok(!rounds.rounds.some(r=>r.event_id===abandoned));
  assert.ok(rounds.rounds.some(r=>r.event_id===id&&!r.revealed));
  const res=h.post({action:'revealResults',credential:h.admin,eventId:id});
  assert.equal(res.ok,true,res.error);assert.equal(get(h,'competitions').blind_pairs.length,4);
  assert.equal(h.ctx.v2Meta(abandoned).locked,false);
});
