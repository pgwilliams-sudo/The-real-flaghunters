const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(require('node:path').join(__dirname,'../v2.js'),'utf8').split('/* V2 adapter:')[0];
function helper(){return vm.runInNewContext(code+'\nV2Busy');}
function button(){const attrs=new Map();return {disabled:false,getAttribute:key=>attrs.get(key)??null,setAttribute:(key,val)=>attrs.set(key,val),removeAttribute:key=>attrs.delete(key)};}
function defer(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
test('repeated tap and sibling action ignored until real async work finishes; native disabled untouched',async()=>{
 const b=helper(),first=button(),other=button(),d=defer();let calls=0;
 const result=b.run(first,()=>{calls++;return d.promise;},'group');
 assert.equal(calls,1);assert.equal(first.getAttribute('aria-busy'),'true');assert.equal(first.getAttribute('aria-disabled'),'true');assert.equal(first.disabled,false);
 assert.equal(b.run(first,()=>calls++,'group'),undefined);assert.equal(b.run(other,()=>calls++,'group'),undefined);assert.equal(calls,1);
 assert.equal(await b.run(other,()=>42,'unrelated'),42);
 assert.equal(first.getAttribute('data-v2-busy'),'true');d.resolve('done');assert.equal(await result,'done');
 assert.equal(first.getAttribute('aria-busy'),null);assert.equal(first.getAttribute('data-v2-busy'),null);
 assert.equal(await b.run(other,()=>++calls,'group'),2);
});
test('failed actions clear busy state, preserve pre-existing accessibility and native validation state',async()=>{
 const b=helper(),a=button();a.setAttribute('aria-disabled','false');a.setAttribute('aria-busy','false');
 await assert.rejects(b.run(a,async()=>{a.disabled=true;throw Error('network failure');}),/network failure/);
 assert.equal(a.getAttribute('aria-disabled'),'false');assert.equal(a.getAttribute('aria-busy'),'false');assert.equal(a.disabled,true);
 assert.equal(await b.run(a,()=>123),123);
});
test('bound dynamic buttons preserve receiver and event, and suppress rapid taps',async()=>{
 const b=helper(),a=button(),d=defer();let calls=0;const e={};
 a.onclick=function(event){assert.equal(this,a);assert.equal(event,e);calls++;return d.promise;};b.bind(a);
 const result=a.onclick(e);a.onclick(e);assert.equal(calls,1);d.resolve(true);assert.equal(await result,true);assert.equal(a.getAttribute('data-v2-busy'),null);
});
test('synchronous exceptions and cancellation restore state',async()=>{
 const b=helper(),a=button();await assert.rejects(b.run(a,()=>{throw Error('oops')}),/oops/);assert.equal(a.getAttribute('aria-busy'),null);
 assert.equal(await b.run(a,()=>undefined),undefined);assert.equal(a.getAttribute('data-v2-busy'),null);
});
