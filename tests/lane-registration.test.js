'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=import('../advanced-map.mjs');

// The GPS trace remains on the mapped carriageway. Steering and paint
// observations show the vehicle crossing one lane in its local frame.
async function replay({side=-1,confidence=1,reverse=false,split=false,outage=false,missing=false,curb=false}={}){
  const y=s=>side*3.5*Math.max(0,Math.min(1,(s-50)/60));
  const nodes=Array.from({length:181},(_,s)=>({x:s,y:y(s),angle:Math.atan((y(s+1)-y(s-1))/2),
    s,localS:s,t:s/10,run:0,split:!s,laneWidth:3.5}));
  const gps=nodes.filter(n=>!outage||n.s<77||n.s>132).map(n=>[n.t,n.s,0]);
  function mark(start,end,slot,axis,style){
    const dist=Array.from({length:end-start+1},(_,i)=>start+i);
    return {dist,pts:dist.flatMap(s=>[s,axis*3.5]),weights:dist.map(()=>confidence),run:0,slot,style,type:'paint'};
  }
  const paths=[mark(0,79,0,.5,1),mark(0,79,1,-.5,1),mark(0,79,2,1.5,2),mark(0,79,3,-1.5,2)];
  if(missing)paths.pop();
  if(curb)paths.push({...mark(0,79,5,-1.55,4),type:'edge'});
  paths.push(mark(80,180,side<0?0:1,side*.5,1),mark(80,180,side<0?1:0,side*1.5,2),
    mark(80,180,side<0?2:3,-side*.5,1));
  const overview={nodes,paths,streets:[],features:split?[{kind:'split',s:94,run:0}]:[]};
  const road={kind:'S1400',pts:reverse?[[180,0],[0,0]]:[[0,0],[180,0]]};
  const {buildLocalMap,finishAlignment}=await api;
  const saved=structuredClone(overview);
  const geo=buildLocalMap(overview,gps,[road]);
  geo.area={lines:[],areas:[]};
  finishAlignment(overview,geo);
  assert.deepEqual(overview,saved);
  const roadAt=s=>geo.lanes.filter(p=>p.ink==='asphalt').flatMap(r=>r.path).find(p=>p[2]===s);
  return {geo,roadAt};
}
for(const side of [-1,1])test('road stays fixed across a '+(side<0?'right':'left')+' merge and slot swap',async()=>{
  const {geo,roadAt}=await replay({side,reverse:side>0});
  for(let s=30;s<=160;s+=2){
    const p=roadAt(s);
    const shift=geo.fusion.mapTranslation(0,s,0,-side*3.5*Math.max(0,Math.min(1,(s-50)/60)),0);
    assert.ok(Math.hypot(...shift)<.12,'background moved with the merging car');
    assert.ok(Math.abs(p[1])<.12,'centre at '+s+' moved to '+p[1]);
    assert.ok(Math.abs(p[5]-5.25)<.15&&Math.abs(p[7]+5.25)<.15);
  }
  assert.ok(Math.abs(geo.fusion.biasAt(0,150)+side*3.5)<.12);
  assert.ok(!geo.lanes.some(p=>p.count||p.ink==='divide'));
});
test('unreliable or incomplete paint does not establish a wider road',async()=>{
  for(const options of [{missing:true},{confidence:.1}]){
    const {roadAt}=await replay(options);
    assert.equal(roadAt(40)[3],7);
  }
});
test('a fork or break in GPS prevents carrying the old width onto the next segment',async()=>{
  for(const options of [{split:true},{outage:true}]){
    const {roadAt}=await replay(options);
    assert.equal(roadAt(160)[3],7);
  }
});

test('a curb can corroborate a missing solid on the far side of two dashed lines',async()=>{
  const {roadAt}=await replay({missing:true,curb:true});
  assert.ok(Math.abs(roadAt(40)[3]-10.5)<.1);
  assert.ok(Math.abs(roadAt(136)[1])<.15);
});
