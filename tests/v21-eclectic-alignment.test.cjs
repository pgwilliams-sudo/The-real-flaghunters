const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path'),source=fs.readFileSync(path.join(__dirname,'../v2.js'),'utf8');
const code=source.slice(source.indexOf('  function seasonTable('),source.indexOf('  async function showSeason('));
const css=fs.readFileSync(path.join(__dirname,'../v2.css'),'utf8');
function render(view,nine,holes){
 const season={view,nine,tee:0,eclectics:[{course:'Fixture',tee:'White',pars:Array.from({length:18},(_,i)=>i+1),[view]:{[nine]:[{name:'Player',total:null,complete:false,holes_recorded:holes.filter(v=>v!==null).length,holes}]}}]};
 return vm.runInNewContext(code+'\nrenderEclectics()',{
   season,escape:String,scoreLegend:'',markedScore:(score,par)=>'<span data-par="'+par+'">'+(score??'—')+'</span>'
 });
}
for(const view of ['gross','net'])for(const [nine,start] of [['front',1],['back',10]])test(view+' '+nine+' nine has one cell per physical hole, including missing scores',()=>{
 const scores=[4,null,3,5,6,2,null,4,5],html=render(view,nine,scores);
 assert.deepEqual([...html.matchAll(/<th scope="col">(\d+)<\/th>/g)].map(m=>+m[1]),Array.from({length:9},(_,i)=>start+i));
 assert.deepEqual([...html.matchAll(/<td class="v2-eclectic-hole" data-hole="(\d+)"><span data-par="(\d+)">([^<]+)<\/span><\/td>/g)].map(m=>[+m[1],+m[2],m[3]]),scores.map((v,i)=>[start+i,start+i,String(v??'—')]));
 assert.equal((html.match(/<col class="v2-eclectic-hole-col">/g)||[]).length,9);
 assert.equal((html.match(/<td/g)||[]).length,12);
});
test('short arrays leave a missing cell rather than shifting the totals',()=>{
 const html=render('gross','back',[4,5]);assert.equal((html.match(/class="v2-eclectic-hole" data-hole=/g)||[]).length,9);
 assert.match(html,/data-hole="18"><span data-par="18">—/);
});
test('eclectic layout fixes column widths, centers header and body, and contains horizontal scrolling',()=>{
 assert.match(css,/\.v2-eclectic-table\s*\{[^}]*table-layout:fixed/);
 assert.match(css,/\.v2-eclectic-table \.v2-eclectic-hole-col\s*\{[^}]*width:5\.5%/);
 assert.match(css,/\.v2-eclectic-table th,\.v2-eclectic-table td\s*\{[^}]*text-align:center/);
 assert.match(css,/\.v2-table-scroll\s*\{[^}]*overflow-x:auto/);
});
