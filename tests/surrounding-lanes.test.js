'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=Promise.all([import('../street-context.mjs'),import('../surrounding-lanes.mjs')]);
const road=(kind,pts,tags={})=>({layer:'transportation',type:2,tags:{class:kind,...tags},parts:[pts]});
const east=road('trunk',[[0,0],[120,0]],{oneway:1});
const west=road('trunk',[[120,20],[0,20]],{oneway:1});
async function plan(...features){
  const [{buildSurroundings},{planSurroundings}]=await api;
  const area=buildSurroundings([{x:0,y:0}],[],[{tile:{bounds:[-200,-200,200,200]},features}]);
  const before=structuredClone(area),result=planSurroundings(area);
  assert.deepEqual(area,before);
  return result;
}
test('parallel opposing highways get a median and estimated lane dividers',async()=>{
  for(const other of [west,road('trunk',[[0,20],[120,20]],{oneway:-1})]){
    const {roads,median}=await plan(east,other);
    assert.equal(median.length,20);
    for(const p of roads){
      assert.equal(p.count,2);
      assert.equal(p.estimated,true);
      assert.equal(p.strips.length,1);
      assert.equal(p.strips[0].type,'divider');
    }
  }
});
test('a parallel street, a ramp, a flyover or brief overlap cannot establish a median',async()=>{
  for(const [kind,x,y,tags] of [
    ['trunk',120,20,{oneway:-1}],['trunk',120,20,{oneway:'no'}],
    ['trunk',120,20,{oneway:1,ramp:1}],['trunk',120,20,{oneway:1,brunnel:'bridge'}],
    ['trunk',120,38,{oneway:1}],['trunk',18,15,{oneway:1}],['primary',120,18,{oneway:1}]
  ]){
    const {roads,median}=await plan(east,road(kind,[[x,y],[0,y]],tags));
    assert.equal(median.length,0);
    assert.equal(roads[0].strips.length,0);
  }
});
test('use actual mapped lane counts first and leave ambiguous two-way splits unpainted',async()=>{
  const {roads}=await plan(road('trunk',[[0,0],[120,0]],{oneway:1,lanes:'3'}),west,
    road('secondary',[[0,48],[120,48]],{lanes:4}),road('primary',[[0,75],[120,75]],{lanes:3}));
  assert.equal(roads[0].count,3);
  assert.equal(roads[0].estimated,false);
  assert.equal(roads[0].strips.length,2);
  assert.equal(roads[1].count,2);
  assert.equal(roads[2].strips.filter(s=>s.dashed).length,2);
  assert.equal(roads[2].strips.filter(s=>s.type==='axis').length,1);
  assert.equal(roads[3].strips.length,0);
});
test('shade unmarked two-way streets without adding a paint stripe or dividing driveways',async()=>{
  const {roads}=await plan(...['minor','service','path','track','rail'].map((kind,i)=>
    road(kind,[[0,i*10],[120,i*10]],{oneway:'no'})));
  assert.deepEqual(roads[0].strips.map(s=>s.type),['opposing']);
  for(const p of roads.slice(1))assert.equal(p.strips.length,0);
});
test('divider gaps follow connected junctions and skip covered segments without moving dash phase',async()=>{
  const [,{visibleStrips}]=await api;
  const {roads:[p]}=await plan(east,west,road('minor',[[49,0],[49,-40]]),
    road('minor',[[78,-30],[78,33]],{brunnel:'bridge'}));
  assert.equal(p.cuts.length,1);
  assert.ok(p.cuts[0][0]<46&&p.cuts[0][1]>52);
  p.road.covered=[false,true,true,true];
  const painted=[];
  for(let i=1;i<p.distance.length;i++)visibleStrips(p,i,p.strips[0],(a,b)=>{
    const s=p.distance[i-1],d=p.distance[i]-s;
    painted.push([s+d*a,s+d*b]);
  });
  assert.equal(painted[0][0],18);
  assert.ok(painted.every(([a,b])=>b<=p.cuts[0][0]||a>=p.cuts[0][1]));
  assert.ok(painted.some(([a])=>a===81));
});
test('a divider inferred from another carriageway stops when the parallel road ends',async()=>{
  const [,{visibleStrips}]=await api;
  const {roads:[p]}=await plan(east,road('trunk',[[60,20],[0,20]],{oneway:1}));
  assert.equal(p.strips.length,1);
  const indices=[];
  for(let i=1;i<p.distance.length;i++)visibleStrips(p,i,p.strips[0],()=>indices.push(i));
  assert.ok(indices.length>0);
  assert.ok(indices.every(i=>p.distance[i]<=60));
});

async function divided(count,{y=10,end=120,first=east,second=west,oneWay=false}={}){
 const [{buildSurroundings},{planSurroundings}]=await api;
 const inventory=[{pts:[[0,y],[end,y]],profile:{count,reported:true,oneWay,width:3.5}}];
 const area=buildSurroundings([{x:0,y:0}],inventory,[{tile:{bounds:[-200,-200,200,200]},features:[first,second]}]);
 return planSurroundings(area);
}
test('a sustained median inventory gives each carriageway its share of the through lanes',async()=>{
 for(const n of [4,6,8]){
  const {roads,median}=await divided(n);
  assert.equal(median.length,20);
  for(const p of roads){
   assert.equal(p.count,n/2);
   assert.equal(p.width,n/2*3.5);
   assert.equal(p.strips.length,n/2-1);
   assert.ok(p.estimated&&p.road.profile.paired);
  }
 }
});
test('a brief, asymmetric, misaligned or directional record cannot establish an even split',async()=>{
 for(const [n,options] of [[6,{end:49}],[5,{}],[6,{y:4.9}],[6,{oneWay:true}]]){
  const {roads}=await divided(n,options);
  assert.ok(roads.every(p=>!p.road.profile?.paired));
 }
 const first=road('trunk',[[0,0],[120,0]],{oneway:1,lanes:4});
 const {roads}=await divided(6,{first});
 assert.equal(roads[0].count,4);
 assert.equal(roads[1].road.profile,undefined);
});
