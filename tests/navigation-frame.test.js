'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=import('../navigation-frame.mjs');

function fixture({gap=false,laneChange=false,other=false}={}){
  const nodes=[],trace=[],path=[];
  for(let s=0;s<=160;s++){
    const y=laneChange?-3.5*Math.max(0,Math.min(1,(s-45)/55)):-1.7;
    const n={run:0,localS:s,s,x:s,y,angle:0,t:s/10};
    nodes.push(n);
    if(gap&&s>60&&s<99)continue;
    // The GPS route runs beside the centreline. The left side of the
    // road is always positive, independently of the current lane.
    trace.push({...n,nodeIndex:s,x:300+s,y:50+y,split:s===0||gap&&s===99});
    path.push([s,0,s,10.5,s,5.25,s,-5.25]);
  }
  const line=y=>({pts:[[300,y],[460,y]],covered:[false,true],kind:'primary'});
  const area={lines:other?[line(48),line(52)]:[line(52)]};
  return {overview:{nodes},geo:{trace,lanes:[{run:0,ink:'asphalt',path}],area}};
}
test('align the roadway to a fixed vector street, preserving the lateral lane change',async()=>{
  const {navigationFrame}=await api;
  const {overview,geo}=fixture({laneChange:true});
  const before=structuredClone({overview,geo}),nav=navigationFrame(overview,geo);
  const checks=[125,42,83,42,141];
  for(const s of checks){
    const q=nav.at(0,s);
    assert.ok(Math.abs(q.north-52)<1e-6);
    assert.ok(Math.abs(q.east-300)<1e-6);
  }
  assert.equal(overview.nodes[125].y-overview.nodes[42].y,-3.5);
  assert.equal(nav.trace.length,geo.trace.length);
  for(const i of checks){
    assert.ok(Math.abs(nav.trace[i].y-overview.nodes[i].y-52)<1e-6);
    assert.equal(nav.trace[i].t,geo.trace[i].t);
  }
  assert.deepEqual({overview,geo},before);
});
test('GPS breaks cannot connect roads between unrelated fixes or runs',async()=>{
  const {navigationFrame}=await api;
  const {overview,geo}=fixture({gap:true});
  const nav=navigationFrame(overview,geo);
  assert.equal(nav.at(0,80),null);
  assert.equal(nav.at(1,30),null);
  assert.equal(nav.at(0,40).end,60);
  assert.equal(nav.at(0,100).start,99);
});
test('parallel ties, bridges, and streets outside the driven route do not pull the car over',async()=>{
  const {navigationFrame}=await api;
  const {overview,geo}=fixture({other:true});
  for(const mode of ['tie','bridge','unmatched']){
    if(mode==='bridge')geo.area.lines=[{...geo.area.lines[0],bridge:true}];
    if(mode==='unmatched')geo.area.lines=[{...geo.area.lines[0],bridge:false,covered:[]}];
    const nav=navigationFrame(overview,geo);
    assert.ok(Math.abs(nav.at(0,80).north-50)<1e-6);
  }
});
test('isolated bad GPS fixes cannot make the mapped car reverse or jump lanes',async()=>{
  const {navigationFrame}=await api;
  const {overview,geo}=fixture();
  geo.trace[80].x-=22;geo.trace[80].y+=10;
  const nav=navigationFrame(overview,geo);
  for(let s=65;s<95;s++){
    const a=nav.at(0,s),b=nav.at(0,s+1);
    assert.ok(Math.hypot(a.east-b.east,a.north-b.north)<.23);
    assert.ok(Math.abs(a.north-52)<.1);
  }
});
test('open only the connected curb at a branch and leave grade-separated crossings intact',async()=>{
  const {navigationFrame}=await api;
  for(const [start,bridge,expected] of [[52,false,3],[52,true,2],[30,false,2]]){
    const {overview,geo}=fixture();
    geo.area.lines.push({pts:[[380,start],[380,74]],width:7,kind:'minor',bridge});
    const edges=navigationFrame(overview,geo).lanes.filter(p=>p.ink==='verge');
    assert.equal(edges.length,expected);
    const right=edges.filter(r=>r.path[0][1]<0);
    assert.equal(right.length,1);
    assert.equal(right[0].path.length,161);
  }
});
test('a misplaced shoulder for 30 metres cannot induce a slalom on a straight road',async()=>{
  const {navigationFrame}=await api;
  const {overview,geo}=fixture();
  for(const q of geo.lanes[0].path){
    if(q[2]<65||q[2]>95)continue;
    for(const i of [1,5,7])q[i]-=2.4;
  }
  const nav=navigationFrame(overview,geo);
  const shift=nav.trace.map(p=>p.y);
  assert.ok(Math.max(...shift)-Math.min(...shift)<.3);
  const surface=nav.lanes.find(l=>l.ink==='asphalt');
  for(const [,y,s] of surface.path)assert.ok(Math.abs(y+nav.at(0,s).north-52)<.1);
});
test('a missing curb does not create a sudden pinch in the road',async()=>{
  const {navigationFrame}=await api;
  const {overview,geo}=fixture();
  for(const q of geo.lanes[0].path){
    if(q[2]<60||q[2]>110)continue;
    q[3]=6;q[5]=3;q[7]=-3;
  }
  const surface=navigationFrame(overview,geo).lanes.find(l=>l.ink==='asphalt');
  for(const [i,p] of surface.path.entries()){
    if(i)assert.ok(Math.abs(p[3]-surface.path[i-1][3])<.06);
    assert.ok(Math.abs(Math.hypot(p[4]-p[6],p[5]-p[7])-p[3])<1e-6);
  }
  assert.ok(surface.path[80][3]<surface.path[0][3]);
});

function turnLane({side=1,stay=false,bend=false,gap=false}={}){
  const {overview,geo}=fixture();
  const sign=side?-1:1;
  // A shoulder becomes the new divider. Map registration alone gradually
  // cancels the lateral displacement when the camera renumbers its stripes.
  for(const n of overview.nodes){
    const s=n.localS,u=Math.max(0,Math.min(1,(s-65)/40));
    n.y=stay?0:sign*3.5*u*u*(3-2*u);
    n.angle=bend&&s>=96?.45:0;
    Object.assign(geo.trace[s],{angle:n.angle,y:52,split:!s||gap&&s===90});
    const c=sign*3.5*u;
    geo.lanes[0].path[s]=[s,c,s,10.5,s,c+5.25,s,c-5.25];
  }
  function line(slot,style,a,b,d){
    const dist=Array.from({length:b-a+1},(_,i)=>i+a);
    return {run:0,type:'paint',slot,style,dist,pts:dist.flatMap(s=>[s,d*sign])};
  }
  overview.paths=[line(side,2,0,61,1.75),line(side,1,61,105,1.75),line(side,2,106,160,5.25),
    line(1-side,1,0,105,-1.75),line(1-side,1,106,160,1.75),line(3-side,2,0,105,-5.25)];
  return {overview,geo};
}
test('an added turn lane widens just the entering side and retains a full lane change',async()=>{
  const {navigationFrame}=await api;
  for(const side of [0,1]){
    const {overview,geo}=turnLane({side});
    const before=structuredClone({overview,geo});
    const nav=navigationFrame(overview,geo);
    const path=nav.lanes.find(r=>r.ink==='asphalt').path;
    const outer=side?7:5,inner=side?5:7;
    assert.ok(Math.abs(path[110][outer]-path[56][outer])>2.5);
    assert.ok(Math.abs(path[110][inner]-path[65][inner])<.01);
    const shifts=nav.trace.slice(45,120).map((p,i)=>p.y-overview.nodes[i+45].y);
    for(let i=1;i<shifts.length-1;i++)assert.ok(Math.abs(shifts[i-1]-2*shifts[i]+shifts[i+1])<.0001);
    assert.deepEqual({overview,geo},before);
  }
});
test('a passing exit, sharp turn or GPS break cannot establish a parallel lane entry',async()=>{
  const {navigationFrame}=await api;
  for(const opts of [{stay:true},{bend:true},{gap:true}]){
    const {overview,geo}=turnLane(opts);
    const nav=navigationFrame(overview,geo);
    const noCrossing=navigationFrame({...overview,paths:[]},geo);
    assert.deepEqual(nav.trace,noCrossing.trace);
  }
});
test('Advanced aligns the same divider across a slot change without editing the observations',async()=>{
  const {navigationFrame}=await api;
  for(const side of [0,1]){
    const {overview,geo}=turnLane({side});
    for(const p of overview.paths){
      for(const [i,s] of p.dist.entries()){
        if(s>=65&&s<=105)p.pts[2*i+1]+=.56*Math.sin((s-65)*Math.PI/20);
      }
    }
    const before=structuredClone(overview);
    const nav=navigationFrame(overview,geo);
    const stripe=nav.paths[1],next=nav.paths[4];
    const y=stripe.dist.map((s,i)=>stripe.pts[2*i+1]);
    assert.ok(Math.max(...y)-Math.min(...y)<.01);
    assert.ok(Math.abs(y.at(-1)-next.pts[1])<.01);
    assert.equal(nav.approach(0,68).bearing,nav.approach(0,111).bearing);
    assert.equal(nav.approach(0,85).weight,1);
    assert.equal(nav.approach(0,161),null);
    assert.deepEqual(overview,before);
  }
});
test('unconfirmed entries leave the camera, paint and shoulder alone',async()=>{
  const {navigationFrame}=await api;
  for(const opts of [{bend:true},{gap:true},{stay:true}]){
    const {overview,geo}=turnLane(opts);
    const nav=navigationFrame(overview,geo);
    assert.equal(nav.approach(0,85),null);
    assert.deepEqual(nav.paths,overview.paths);
  }
});
test('the chase camera holds the road while the BMW crosses to either side',async()=>{
  const {navigationFrame}=await api;
  for(const side of [0,1]){
    const {overview,geo}=turnLane({side});
    const nav=navigationFrame(overview,geo);
    for(let s=55;s<120;s++){
      const {x,y}=overview.nodes[s];
      const cam=nav.approach(0,s,x,y);
      assert.ok(Math.abs(y+cam.north-(side?-1:1)*1.75)<.001);
      assert.ok(Math.abs(cam.east)<.001);
    }
    const {x,y}=overview.nodes[160];
    assert.equal(nav.approach(0,160,x,y),null);
  }
});

test('the turn pocket opens outside all three through lanes in both directions',async()=>{
 const {navigationFrame}=await api;
 for(const side of [0,1]){
  const {overview,geo}=turnLane({side});
  Object.assign(geo.area.lines[0],{oneWay:true,profile:{count:3,paired:true,oneWay:true}});
  const before=structuredClone({overview,geo});
  const nav=navigationFrame(overview,geo);
  const surface=nav.lanes.find(r=>r.ink==='asphalt');
  assert.equal(surface.through,3);
  assert.ok(surface.path[55][3]>10);
  assert.ok(surface.path[120][3]>14);
  const extra=nav.lanes.filter(r=>r.ink==='guide'&&r.path.some(q=>q[2]===120));
  // Only the pocket divider remains in the fixture after station 105.
  assert.equal(extra.length,2);
  const positions=extra.map(r=>r.path.find(q=>q[2]===120)[1]*(side?1:-1)).sort((a,b)=>a-b);
  assert.ok(Math.abs(positions[0]-1.75)<.1&&Math.abs(positions[1]-5.25)<.1);
  assert.deepEqual({overview,geo},before);
 }
});
test('directional lane tags fill missing stripes once and leave uncertain roads alone',async()=>{
 const {navigationFrame}=await api;
 const {overview,geo}=fixture();
 Object.assign(geo.area.lines[0],{oneWay:true,taggedLanes:3});
 const dist=overview.nodes.map(n=>n.s);
 overview.paths=[{run:0,type:'paint',slot:0,style:1,dist,pts:dist.flatMap(s=>[s,1.75])}];
 const nav=navigationFrame(overview,geo);
 assert.equal(nav.lanes.filter(r=>r.ink==='guide').length,1);
 geo.lanes[0].uncertain='parallel';
 assert.ok(!navigationFrame(overview,geo).lanes.some(r=>r.ink==='guide'));
});
test('repeated measured edges can veto widening a narrow road to fit a directional count',async()=>{
 const {navigationFrame}=await api;
 const {overview,geo}=fixture();
 Object.assign(geo.area.lines[0],{oneWay:true,taggedLanes:4});
 const dist=overview.nodes.map(n=>n.s);
 overview.paths=[4,5].map(slot=>({run:0,type:'edge',slot,dist,pts:dist.flatMap(s=>[s,slot===4?3:-3])}));
 const nav=navigationFrame(overview,geo);
 assert.equal(nav.lanes.find(r=>r.ink==='asphalt').through,undefined);
 assert.ok(!nav.lanes.some(r=>r.ink==='guide'));
});
