const {test, beforeEach, afterEach}=require('node:test');
const assert=require('node:assert/strict');
let Remote; try { Remote=require('../remote-source.js'); } catch {}
const originalFetch=global.fetch; const originalStorage=global.sessionStorage;
beforeEach(()=>{const data=new Map();global.sessionStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};});
afterEach(()=>{global.fetch=originalFetch;global.sessionStorage=originalStorage;});
test('remote helper is exported',()=>assert.equal(typeof Remote,'function'));
test('private URLs normalize while code is removed from origin',()=>{assert.deepEqual(Remote.parseInput('172.16.2.4'),{baseUrl:'http://172.16.2.4:8765',code:''});assert.deepEqual(Remote.parseInput('http://192.168.1.2:8765/?code=12345678'),{baseUrl:'http://192.168.1.2:8765',code:'12345678'});assert.equal(Remote.parseInput('https://10.0.0.1:8766').baseUrl,'https://10.0.0.1:8766');});
test('rejects public, encoded, credentialed and ambiguous addresses',()=>{for(const input of ['https://example.com','8.8.8.8','http://user:pass@10.0.0.1','ftp://10.0.0.1','http://10.0.0.1:0','http://10.0.0.1:99999','http://0x7f000001','http://127.1','http://010.0.0.1','http://10.0.0.1\\@evil.com','http://10.0.0.1/api','http://10.0.0.1/?code=1234','http://10.0.0.1/?token=secret'])assert.throws(()=>Remote.parseInput(input),undefined,input);});
test('pairs with omitted cookies, origin scoped bearer and resumes without code',async()=>{const calls=[];global.fetch=async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/pair')?{token:'bearer-secret',csrf:'csrf-secret'}:[])};const car=await Remote.connect('10.0.0.2',{code:'12345678'});assert.equal(car.kind,'car');await (await car.fetch('/api/v1/version')).json();assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[1].opts.headers.get('Authorization'),'Bearer bearer-secret');assert.equal(calls[1].opts.headers.get('X-CSRF-Token'),null);assert.equal(calls[1].opts.redirect,'error');await assert.rejects(()=>car.fetch('https://example.com/api/v1/version'));await assert.rejects(()=>car.fetch('/api/v1/../outside'));await assert.rejects(()=>car.fetch('/api/v1/%2e%2e/outside'));await assert.rejects(()=>car.fetch('/api/v1/version',{headers:{Authorization:'evil'}}));car.close();calls.length=0;const resumed=await Remote.connect('10.0.0.2');assert.equal(calls.length,1);assert.match(calls[0].url,/recordings$/);resumed.close();await assert.rejects(()=>Remote.connect('10.0.0.3'),/8.digit/);});
test('close and caller abort cancel outstanding response bodies',async()=>{let received;global.fetch=async(url,opts)=>{if(url.endsWith('/pair'))return Response.json({token:'t',csrf:'c'});received=opts.signal;return new Response(new ReadableStream({start(){}}));};const car=await Remote.connect('10.0.0.2',{code:'12345678'});const response=await car.fetch('/api/v1/preview/a');car.close();assert.equal(received.aborted,true);await assert.rejects(()=>response.text(),{name:'AbortError'});});
test('aborted connection never persists a late pairing response',async()=>{let finish;global.fetch=()=>new Promise(r=>finish=r);const abort=new AbortController();const pending=Remote.connect('10.0.0.2',{code:'12345678',signal:abort.signal});abort.abort();finish(Response.json({token:'late',csrf:'c'}));await assert.rejects(()=>pending,{name:'AbortError'});global.fetch=originalFetch;await assert.rejects(()=>Remote.connect('10.0.0.2'),/8.digit/);});
test('pair errors never display untrusted response HTML or secrets',async()=>{global.fetch=async()=>new Response('<script>SECRET</script>',{status:409});await assert.rejects(()=>Remote.connect('10.0.0.2',{code:'12345678'}),e=>/Connect/.test(e.message)&&!e.message.includes('SECRET'));});
test('explicit default HTTP port retains a valid exact origin',async()=>{assert.equal(Remote.parseInput('http://10.0.0.2:80').baseUrl,'http://10.0.0.2');global.fetch=async url=>Response.json(url.endsWith('/pair')?{token:'t',csrf:'c'}:[]);const car=await Remote.connect('http://10.0.0.2:80',{code:'12345678'});await (await car.fetch('/api/v1/version')).json();car.close();});
test('capture streaming preserves chunks, headers and stays open past header timeout',async()=>{let stream;global.fetch=async url=>url.endsWith('/pair')?Response.json({token:'t',csrf:'c'}):new Response(new ReadableStream({start(c){stream=c;}}),{headers:{'Content-Length':'6','Content-Type':'application/octet-stream'}});const car=await Remote.connect('10.0.0.2',{code:'12345678'});const response=await car.fetch('/api/v1/recordings/clip/capture.bvr',{timeoutMs:5});assert.equal(response.headers.get('Content-Length'),'6');const reader=response.body.getReader();stream.enqueue(new Uint8Array([1,2,3]));assert.deepEqual((await reader.read()).value,new Uint8Array([1,2,3]));await new Promise(r=>setTimeout(r,15));stream.enqueue(new Uint8Array([4,5,6]));assert.deepEqual((await reader.read()).value,new Uint8Array([4,5,6]));stream.close();assert.equal((await reader.read()).done,true);car.close();});
test('JSON response body inactivity is bounded and caller abort after headers cancels',async()=>{global.fetch=async url=>url.endsWith('/pair')?Response.json({token:'t',csrf:'c'}):new Response(new ReadableStream({start(){}}));const car=await Remote.connect('10.0.0.2',{code:'12345678'});const response=await car.fetch('/api/v1/version',{timeoutMs:5});await assert.rejects(()=>response.json(),{name:'TimeoutError'});const controller=new AbortController();const body=await car.fetch('/api/v1/recordings/clip/capture.bvr',{signal:controller.signal});controller.abort();await assert.rejects(()=>body.arrayBuffer(),{name:'AbortError'});car.close();});
test('expired saved session requires a fresh code and clears only that car session',async()=>{global.fetch=async url=>Response.json(url.endsWith('/pair')?{token:'t',csrf:'c'}:[]);(await Remote.connect('10.0.0.2',{code:'12345678'})).close();global.fetch=async()=>new Response('',{status:401});await assert.rejects(()=>Remote.connect('10.0.0.2'),/8.digit/);assert.equal(global.sessionStorage.getItem('bimmervision.car.session:http://10.0.0.2:8765'),null);});
test('loopback hosts are restricted to local development pages',()=>{const original=Object.getOwnPropertyDescriptor(globalThis,'location');try{Object.defineProperty(globalThis,'location',{configurable:true,value:{hostname:'hexphase.github.io'}});assert.throws(()=>Remote.parseInput('localhost'),/development|private/);assert.throws(()=>Remote.parseInput('127.0.0.1'),/development|private/);Object.defineProperty(globalThis,'location',{configurable:true,value:{hostname:'localhost'}});assert.equal(Remote.parseInput('127.0.0.1').baseUrl,'http://127.0.0.1:8765');}finally{if(original)Object.defineProperty(globalThis,'location',original);else delete globalThis.location;}});

test('all bearer requests omit cookie CSRF headers for the restricted car CORS policy',async()=>{const calls=[];global.fetch=async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/pair')?{token:'bearer-secret',csrf:'csrf-secret'}:[]);};const car=await Remote.connect('10.0.0.2',{code:'12345678'});for(const [path,options] of [['/api/v1/recordings',{}],['/api/v1/version',{}],['/api/v1/capabilities',{}],['/api/v1/recordings/clip/lock',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}]])await (await car.fetch(path,options)).json();car.close();const resumed=await Remote.connect('10.0.0.2');resumed.close();for(const call of calls.filter(call=>!call.url.endsWith('/pair'))){assert.equal(call.opts.headers.get('Authorization'),'Bearer bearer-secret');assert.equal(call.opts.headers.get('X-CSRF-Token'),null);assert.equal(call.opts.headers.get('X-BV-CSRF'),null);assert.equal(call.opts.credentials,'omit');}const next=await Remote.connect('10.0.0.2');for(const header of ['X-CSRF-Token','X-BV-CSRF'])await assert.rejects(()=>next.fetch('/api/v1/version',{headers:{[header]:'injected'}}),/credentials/);next.close();});

test('explicit fresh pairing bypasses a valid saved session and carries authenticated selected IDs',async()=>{
 const calls=[],ids=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'];
 global.sessionStorage.setItem('bimmervision.car.session:http://10.0.0.2:8765',JSON.stringify({token:'saved',csrf:'saved'}));
 global.fetch=async(url,options)=>{calls.push({url,options});return Response.json({token:'new',csrf:'new',backupClipIds:ids});};
 const source=await Remote.connect('10.0.0.2',{code:'12345678'});
 assert.equal(calls.length,1);assert.match(calls[0].url,/pair$/);assert.deepEqual(source.backupClipIds,ids);assert(Object.isFrozen(source.backupClipIds));source.close();
});
test('pair response rejects malformed or duplicate handoff selection before saving credentials',async()=>{
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 for(const ids of [[],[id,id.toUpperCase()],['bad'],Array(1001).fill(id),'bad']){
  global.fetch=async()=>Response.json({token:'new',csrf:'new',backupClipIds:ids});
  await assert.rejects(()=>Remote.connect('10.0.0.2',{code:'12345678'}),/Invalid backup selection/);
  assert.equal(global.sessionStorage.getItem('bimmervision.car.session:http://10.0.0.2:8765'),null);
 }
});

test('reconnect only uses the explicit tab selection, never replays a pairing code, and clears rejected sessions', async()=>{
 const requests=[];
 global.fetch=async (url,opts)=>{
  requests.push([url,opts.method||'GET']);
  return url.endsWith('/pair')?Response.json({token:'test',csrf:'test'}):new Response(null,{status:403});
 };
 assert.equal(Remote.savedOrigin(),null);
 const car=await Remote.connect('10.0.0.2',{code:'12345678'});
 assert.equal(Remote.savedOrigin(),null);
 car.setAutoResume(true);
 assert.equal(Remote.savedOrigin(),car.baseUrl);
 car.setAutoResume(false);
 assert.equal(Remote.savedOrigin(),null);
 car.setAutoResume(true);
 await assert.rejects(Remote.connect(car.baseUrl+'/?code=12345678',{resumeOnly:true}));
 await assert.rejects(Remote.connect(car.baseUrl,{resumeOnly:true}));
 assert.equal(Remote.savedOrigin(),null);
 assert.deepEqual(requests,[[car.baseUrl+'/api/v1/pair','POST'],[car.baseUrl+'/api/v1/recordings','GET']]);
});
test('resuming a session reuses the validated catalog once and refreshes on the next request',async()=>{
 let reads=0;
 global.fetch=async url=>url.endsWith('/pair')?Response.json({token:'test',csrf:'test'}):Response.json({recordings:[],reads:++reads});
 const car=await Remote.connect('10.0.0.2',{code:'12345678'});
 car.setAutoResume(true);
 const resumed=await Remote.connect(car.baseUrl,{resumeOnly:true});
 assert.equal(reads,1);
 for(const expected of [1,2]){
  const response=await resumed.fetch('/api/v1/recordings');
  assert.equal((await response.json()).reads,expected);
 }
 resumed.close();
});
