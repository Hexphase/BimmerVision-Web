'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=import('../advanced-map.mjs');
function line(a,b,y=3.5,slot=4){
  const dist=Array.from({length:2*(b-a)+1},(_,i)=>a+i/2);
  return {run:1,slot,type:slot>=4?'edge':'paint',style:slot>=4?4:1,color:1,
    fadeStart:true,fadeEnd:true,dist,pts:dist.flatMap(s=>[s,typeof y==='function'?y(s):y])};
}
async function fixture(paths,{count=2,dy=0,parallel=false,outage=false,lines=[],features=[]}={}){
  const nodes=Array.from({length:101},(_,s)=>({
    t:s/10,x:s,y:0,s,localS:s,run:1,angle:0,split:!s,laneWidth:3.5
  }));
  const gps=nodes.filter(p=>!outage||p.s<=15||p.s>=65).map(p=>[p.t,p.x,p.y]);
  const overview={nodes,paths,streets:[],features};
  const road=(count,y)=>({kind:'S1400',pts:[[0,y],[105,y]],
    profile:{count,width:3.5,oneWay:count===3,reported:true}});
  const roads=[road(count,dy)];
  if(parallel)roads.push(road(4,dy+.3));
  const {buildLocalMap,finishAlignment}=await api;
  const before=structuredClone(overview);
  const geo=buildLocalMap(overview,gps,roads);
  geo.area={lines,areas:[]};
  finishAlignment(overview,geo);
  assert.deepEqual(overview,before,'the player keeps original road geometry');
  return geo;
}
test('KAFAS curbs and painted lines separately align a laterally displaced map',async()=>{
  const a=await fixture([line(0,100),line(0,100,-3.5,5)],{dy:-1.1});
  assert.ok(Math.abs(a.fusion.biasAt(1,50)-1.1)<.01);
  const b=await fixture([line(0,100,1.75,0),line(0,100,-1.75,1)],{count:3,dy:.86});
  assert.ok(Math.abs(b.fusion.biasAt(1,50)+.86)<.01);
  const weak=line(0,100,1.75,0);
  weak.weights=weak.dist.map(()=>.15);
  assert.equal((await fixture([weak],{count:3,dy:.86})).fusion.biasAt(1,50),0);
});
test('map repairs an isolated spike, preserving persistent disagreements and unknown lane counts',async()=>{
  const bump=n=>line(0,100,s=>s>=47&&s<=47+n?4.7:3.5);
  const a=await fixture([bump(4)]);
  assert.equal(a.fusion.changes.filter(c=>c.kind==='correction').length,1);
  const adjusted=a.fusion.paths.find(p=>p.repair);
  assert.ok(Math.abs(adjusted.pts[2*adjusted.dist.indexOf(49)+1]-3.5)<.01);
  for(const b of [await fixture([bump(23)]),await fixture([bump(4)],{count:0})])
    assert.equal(b.fusion.changes.length,0);
});
test('fills short gaps with a single continuation from one exact camera endpoint to the next',async()=>{
  const a=line(0,32,1.75,0),b=line(44,100,1.8,0);
  const seam={...line(32,44,1.77,0),type:'bridge'};
  const geo=await fixture([a,b,seam],{count:3});
  assert.deepEqual(geo.fusion.changes.map(c=>c.kind),['join']);
  const fixed=geo.fusion.paths.find(p=>p.repair);
  assert.deepEqual(fixed.pts.slice(0,2),a.pts.slice(-2));
  assert.deepEqual(fixed.pts.slice(-2),b.pts.slice(0,2));
  assert.ok(!geo.fusion.paths.some(p=>p.type==='bridge'));
  assert.ok(!geo.lanes.some(l=>l.ink==='guide'&&l.path.some(([x,y])=>x===38&&y>0)));
});
test('connects both ends of a measured edge without double fades',async()=>{
  const geo=await fixture([line(20,55)]);
  const near=geo.lanes.find(l=>l.joinedEnd),far=geo.lanes.find(l=>l.joinedStart);
  assert.deepEqual(near.path.at(-1).slice(0,3),[20,3.5,20]);
  assert.deepEqual(far.path[0].slice(0,3),[55,3.5,55]);
  assert.ok([near,far].every(l=>l.path.every((p,i)=>!i||p[2]>l.path[i-1][2])));
  assert.ok(!geo.fusion.paths[0].fadeStart&&!geo.fusion.paths[0].fadeEnd);
});
test('no map repair through a GPS outage, ambiguous parallel roads, a split or a long gap',async()=>{
  for(const options of [{outage:true},{parallel:true},{features:[{kind:'split',run:1,s:39}]}]){
    const geo=await fixture([line(0,34),line(44,100)],options);
    assert.ok(!geo.fusion?.changes.length,JSON.stringify([options,geo.fusion?.changes,geo.fits.map(f=>[f.samples[0].s,f.samples.at(-1).s])]));
  }
  const geo=await fixture([line(0,20),line(52,100)]);
  assert.ok(!geo.fusion.paths.some(p=>p.repair));
});
test('a mapped T junction keeps the side road open and joins only the far curb',async()=>{
  const lines=[[[0,0],[40,0],[100,0]],[[40,0],[40,30]]].map(pts=>({pts,width:7,kind:'road'}));
  const geo=await fixture([line(0,35),line(45,100),line(0,35,-3.5,5),line(45,100,-3.5,5)],{lines});
  assert.deepEqual(geo.fusion.changes.map(c=>[c.kind,c.slot]),[['join',5]]);
});
test('a mapped opening cuts through a pre-existing Standard bridge only on its own side',async()=>{
  const lines=[[[0,0],[40,0],[100,0]],[[40,0],[40,30]]].map(pts=>({pts,width:6,kind:'road'}));
  const paths=[{...line(30,50),type:'bridge'},{...line(30,50,-3.5,5),type:'bridge'}];
  const geo=await fixture(paths,{lines});
  const left=geo.fusion.paths.filter(p=>p.slot===4);
  assert.equal(left.length,2);
  assert.ok(left.every(p=>p.dist.every(s=>Math.abs(s-40)>=3.7)));
  assert.deepEqual(geo.fusion.paths.find(p=>p.slot===5),paths[1]);
  assert.deepEqual(geo.fusion.changes.map(c=>c.kind),['opening']);
});
test('a curved continuation follows the world path instead of cutting a straight chord',async()=>{
  const {reconcile}=await import('../lane-fusion.mjs');
  const radius=32,pt=(s,d)=>[(radius-d)*Math.sin(s/radius),radius-(radius-d)*Math.cos(s/radius)];
  const samples=Array.from({length:61},(_,s)=>{
    const [x,y]=pt(s,0);
    return {s,x,y,a:s/radius,width:3.5,center:0,bias:0};
  });
  const paths=[line(0,24),line(36,60)];
  for(const p of paths)p.pts=p.dist.flatMap(s=>pt(s,3.5));
  const fit=reconcile({paths},{fits:[{run:1,count:2,samples}]});
  const joined=fit.paths.find(p=>p.repair);
  const i=joined.dist.indexOf(30)*2;
  const [x,y]=pt(30,3.5);
  assert.ok(Math.hypot(joined.pts[i]-x,joined.pts[i+1]-y)<.01);
});
test('matching two curbs distinguishes a plausible carriageway from a wider nearby one',async()=>{
  const geo=await fixture([line(0,100),line(0,100,-3.5,5)],{parallel:true});
  assert.ok(geo.fits.length&&geo.fits.every(f=>f.count===2));
});
