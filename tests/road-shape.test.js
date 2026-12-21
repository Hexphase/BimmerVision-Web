'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=import('../advanced-map.mjs');
const node=s=>({x:s,y:0,s,localS:s,t:s/10,angle:0,run:0,split:!s});
const nodes=Array.from({length:121},(_,i)=>node(i));
const gps=nodes.map(n=>[n.t,n.x,n.y]);
function boundary(slot,a,b,offset,confidence=1){
  const dist=Array.from({length:b-a+1},(_,i)=>i+a);
  return {run:0,slot,dist,weights:dist.map(()=>confidence),type:slot>=4?'edge':'paint',
    pts:dist.flatMap(s=>[s,typeof offset==='function'?offset(s):offset])};
}
const road=(count=0,y=0)=>({kind:'S1400',pts:[[0,y],[120,y]],
  profile:count?{count,width:3.5,oneWay:false,reported:true}:undefined});
async function fit(paths,roads=[road()]){
  const {buildLocalMap}=await api;
  return buildLocalMap({nodes,streets:[],paths},gps,roads);
}
const surface=geo=>geo.lanes.filter(r=>r.ink==='asphalt');
const at=(geo,s)=>surface(geo).flatMap(r=>r.path).find(p=>p[2]===s);
const close=(x,y,tol=.08)=>assert.ok(Math.abs(x-y)<tol,`${x} should be near ${y}`);

test('one missing curb retains the local measured width and lateral position on an unmarked street',async()=>{
  const geo=await fit([boundary(4,0,120,6.4),boundary(5,0,46,-2.2),boundary(5,72,120,-2.2)]);
  const p=at(geo,60);
  close(p[3],8.6);close(p[1],2.1);
  assert.ok(!geo.lanes.some(r=>['guide','divide'].includes(r.ink)));
});
test('a weak curb projection cannot expand the mapped road into a parking lot',async()=>{
  const geo=await fit([boundary(4,0,120,3.5),boundary(5,0,44,-3.5),
    boundary(5,46,74,-10,.1),boundary(5,76,120,-3.5)],[road(2)]);
  close(at(geo,60)[3],7);
});
test('a two-way US road uses repeated ego stripes to distinguish the road axis from the car path',async()=>{
  const result=await fit([boundary(0,0,120,1.75),boundary(1,0,120,-1.75)],[road(2)]);
  close(at(result,60)[1],1.75,.18);
  close(at(result,60)[3],7);
  assert.ok(!result.lanes.some(r=>r.ink==='divide'));
});
test('the road surface and its changing limits use the same sections on a bend',async()=>{
  const {buildLocalMap}=await api;
  const positions=nodes.map(n=>({...n,x:70*Math.sin(n.s/70),y:70*(1-Math.cos(n.s/70)),angle:n.s/70,
    laneWidth:3+.008*n.s}));
  const track=positions.map(n=>[n.t,n.x,n.y]);
  const geo=buildLocalMap({nodes:positions,streets:[],paths:[]},track,[{...road(2),pts:track.map(t=>t.slice(1))}]);
  const path=surface(geo)[0].path;
  assert.ok(path.at(-1)[3]>path[0][3]+1);
  for(const p of path){
    const [x,y,s,w,lx,ly,rx,ry]=p;
    close(Math.hypot(lx-rx,ly-ry),w,.001);
    close((lx+rx)/2,x,.001);close((ly+ry)/2,y,.001);
    close((lx-rx)*Math.cos(s/70)+(ly-ry)*Math.sin(s/70),0,.001);
  }
});
test('identical TIGER and HPMS lines keep the lane inventory in either response order',async()=>{
  const {localRoads}=await api;
  const feature=attributes=>({geometry:{paths:[[[0,0],[.001,0]]]},attributes});
  const features=[feature({MTFCC:'S1400'}),feature({THROUGH_LANES:4,LANE_WIDTH:12})];
  for(const list of [features,features.slice().reverse()]){
    const roads=localRoads([{features:list}],{lat:0,lon:0});
    assert.equal(roads.length,1);assert.equal(roads[0].profile?.count,4);
  }
});
test('vector road geometry fills missing public inventory without claiming lane counts or matching footpaths',async()=>{
  const {buildLocalMap,finishAlignment}=await api;
  const overview={nodes,streets:[],paths:[]};
  for(const kind of ['minor','path','rail','service','stream']){
    const geo=buildLocalMap(overview,gps,[]);
    geo.area={vector:true,lines:[{kind,width:6,pts:[[0,0],[120,0]]}]};
    finishAlignment(overview,geo);
    assert.equal(surface(geo).length,kind==='minor'?1:0);
    assert.ok(!geo.lanes.some(l=>l.count));
  }
});
test('a parallel street intersection cannot open the current road',async()=>{
  const {finishAlignment}=await api;
  const geo=await fit([]);
  geo.area={lines:[[[0,0],[120,0]],[[0,9],[60,9],[120,9]],[[60,9],[60,25]]]
    .map(pts=>({kind:'minor',pts,width:6.8}))};
  finishAlignment({nodes,paths:[],streets:[]},geo);
  assert.equal(geo.lanes.filter(l=>l.ink==='verge').length,2);
});
test('a change of lane inventory along one continuous match does not leave a crack in the surface',async()=>{
  const geo=await fit([],[{...road(2),pts:[[0,0],[60,0]]},{...road(4),pts:[[60,0],[120,0]]}]);
  const [a,b]=surface(geo);
  assert.ok(a.joinedEnd&&b.joinedStart);
  assert.deepEqual(a.path.at(-1),b.path[0]);
  for(const {path} of [a,b])for(let i=1;i<path.length;i++){
    assert.ok(Math.abs(path[i][3]-path[i-1][3])/(path[i][2]-path[i-1][2])<.5);
  }
});
test('a short loss of inventory does not double a one-way street width or add markings',async()=>{
  const result=await fit([],[{pts:[[0,0],[80,0]],profile:{oneWay:true,count:1,width:3.5,reported:true}},
    {kind:'S1400',pts:[[80,0],[120,0]]}]);
  const [a,b]=surface(result);
  assert.equal(a.count,1);assert.equal(b.count,0);
  close(at(result,90)[3],3.5);
  assert.ok(!result.lanes.some(p=>p.ink==='guide'||p.ink==='divide'));
});
test('a side-road opening ends at its measured map interval between samples',async()=>{
  const {finishAlignment}=await api;
  const geo=await fit([]);
  geo.area={lines:[[[0,0],[60.25,0],[120,0]],[[60.25,0],[60.25,25]]]
    .map(pts=>({kind:'minor',pts,width:5.2}))};
  finishAlignment({nodes,paths:[],streets:[]},geo);
  const [near,far]=geo.lanes.filter(r=>r.ink==='verge'&&r.path[0][1]>0);
  const opening=geo.openings.get(0)[0];
  close(near.path.at(-1)[2],opening.center-opening.span,.001);
  close(far.path[0][2],opening.center+opening.span,.001);
});
