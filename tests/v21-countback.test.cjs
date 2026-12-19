const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {harness}=require('./harness.cjs');
const source=fs.readFileSync(path.join(__dirname,'../v2.js'),'utf8');
const code=source.slice(source.indexOf('const V2Countback='),source.indexOf('/* V2 adapter:'));
const countback=vm.runInNewContext(code+'\nV2Countback');
const card=(id,values={})=>Array.from({length:18},(_,i)=>({player_id:id,hole:i+1,stableford:values[i+1]??2}));
const row=(id,scores)=>({player_id:String(id),name:'Player '+id,stableford:scores.reduce((n,s)=>n+s.stableford,0),revealed:true});
function fixture(changesA,changesB){
 const a=card(1,changesA),b=card(2,changesB);
 return {a,b,rows:[row(2,b),row(1,a)],scores:[...a,...b]};
}
for(const [label,changesA,changesB] of [
 ['last nine',{1:1,10:3},{}],
 ['last six',{10:1,13:3},{}],
 ['last three',{13:1,16:3},{}],
 ['hole 18',{16:1,18:3},{}]
])test('matches POTY for a tie separated on '+label,()=>{
 const f=fixture(changesA,changesB);const ranked=countback.rank(f.rows,f.scores,true);
 assert.deepEqual(Array.from(ranked.rows,p=>[p.player_id,p.rank,p.shared]),[['1',1,false],['2',2,false]]);
 assert.equal(ranked.ties[0].applied,true);
 assert.equal(harness().ctx.comparePotyResults({...f.rows[1],scores:f.a},{...f.rows[0],scores:f.b})<0,true);
});
test('unresolved ties share their position and next place is skipped',()=>{
 const a=card('a'),b=card('b'),c=card('c',{1:1});
 const result=countback.rank([row('a',a),row('b',b),row('c',c)],[...a,...b,...c],true);
 assert.deepEqual(Array.from(result.rows,p=>[p.rank,p.shared]),[[1,true],[1,true],[3,false]]);
});
test('a BLOB is a valid zero-point hole and physical back nine ignores stored order',()=>{
 const f=fixture({1:0,18:4},{}),ranked=countback.rank(f.rows,[...f.scores].reverse(),true);
 assert.equal(ranked.rows[0].player_id,'1');assert.equal(ranked.rows[0].countback[3],4);
});
test('live ties do not read score breakdowns or use hidden values',()=>{
 const f=fixture({1:1,18:3},{}),result=countback.rank(f.rows, f.scores, false);
 assert.deepEqual(Array.from(result.rows,p=>[p.rank,p.countback]),[[1,null],[1,null]]);
 assert.equal(result.ties[0].applied,false);
});
test('incomplete, duplicate or inconsistent scorecards do not create a false winner',()=>{
 const f=fixture({1:1,18:3},{});
 for(const scores of [null,f.scores.slice(1),[...f.scores,f.a[0]],f.scores.map(s=>s===f.a[0]?{...s,stableford:9}:s)]){
  const r=countback.rank(f.rows,scores,true);
  assert.deepEqual(Array.from(r.rows,p=>[p.rank,p.countback]),[[1,null],[1,null]]);
  assert.equal(r.ties[0].applied,false);
 }
});
test('distinct total scores never require countback',()=>{
 const a=card('a'),b=card('b',{1:1});assert.equal(countback.hasTies([row('a',a),row('b',b)]),false);
 assert.deepEqual(Array.from(countback.rank([row('b',b),row('a',a)],null,true).rows,p=>p.rank),[1,2]);
});
test('results show five compact columns, place numbers, method and per-player countback values',()=>{
 const f=fixture({1:1,18:3},{});
 const htmlCode=source.slice(source.indexOf('  function countbackNote('),source.indexOf('  renderLeaderboard='));
 const rows=f.rows.map(p=>({...p,total:{holes:18,gross:80,stableford:p.stableford},front9:{stableford:18},back9:{stableford:18}}));
 const html=vm.runInNewContext(htmlCode+'\nleaderboardTable(rows,scores)',{V2Countback:countback,escape:String,rows,scores:f.scores});
 assert.match(html,/holes 10–18, then 13–18, then 16–18, then hole 18/);
 assert.match(html,/36 Stableford points/);assert.match(html,/1\. Player 1/);assert.match(html,/2\. Player 2/);
 assert.match(html,/<td>19<\/td><td>13<\/td><td>7<\/td><td>3<\/td>/);
 assert.match(html,/<th scope="col">Player<\/th><th scope="col">Gross<\/th><th scope="col">Stb<\/th><th scope="col">F9<\/th><th scope="col">B9<\/th>/);
});
