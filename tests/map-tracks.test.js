const test=require('node:test'),assert=require('node:assert/strict');
const api=import('../map-tracks.mjs');

test('GPS overlay preserves recorded fixes and breaks at dropouts and impossible jumps',async()=>{
 const {gpsPoints,gpsAt}=await api;
 const raw=[[0,2,3],[1,6,7],[1,0,0],[1.8,NaN,8],[5,8,12],[5.1,101,101]];
 const before=structuredClone(raw);
 const pts=gpsPoints(raw);
 assert.deepEqual(raw,before);
 assert.deepEqual(pts.map(p=>p.split),[true,false,true,true]);
 assert.deepEqual(gpsAt(pts,.5),{t:.5,x:4,y:5});
 assert.equal(gpsAt(pts,3),null);
 assert.equal(gpsAt(pts,-1),null);
 assert.equal(gpsAt(pts,7),null);
 assert.equal(gpsAt([],1),null);
});

test('local GPS registration keeps independent offsets for each continuous drive',async()=>{
 const {recordedTrace,localOffsets}=await api;
 const nodes=Array.from({length:100},(_,i)=>({run:i<50?0:1,split:i%50===0,t:i*.1,s:i,localS:i%50,x:i%50,y:1}));
 const fixes=nodes.filter((_,i)=>i%5===0).map(n=>[n.t,n.x+(n.run?100:5),4]);
 const before=structuredClone(nodes);
 const offsets=localOffsets(nodes,recordedTrace(nodes,fixes));
 for(const run of [0,1]){
   const offset=offsets.at(run,20);
   assert.ok(Math.abs(offset.east-(run?100:5))<1e-6);
   assert.ok(Math.abs(offset.north-3)<1e-6);
 }
 assert.equal(offsets.at(2,20),undefined);
 assert.deepEqual(nodes,before);
});

test('Map has independent route layers and leaves the playback timeline in its own tab',()=>{
 const html=require('node:fs').readFileSync(require.resolve('../player.html'),'utf8');
 const panel=html.split('<section id="mapPreview"')[1].split('</section>')[0];
 for(const layer of ['drive','gps'])assert.ok(panel.includes('type="checkbox" name="'+layer+'" checked'));
 assert.doesNotMatch(panel,/timeline|scrubber|bv-context/i);
 assert.match(html,/<section id="timelinePreview"[\s\S]+id="driveTimeline"/);
});
