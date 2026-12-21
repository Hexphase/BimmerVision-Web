'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const api=import('../street-context.mjs');
const trace=Array.from({length:101},(_,x)=>({x,y:0,run:0,localS:x,angle:0}));
const line=(kind,pts,extras={})=>({layer:'transportation',tags:{class:kind,...extras},type:2,parts:[pts]});
const tile=features=>({tile:{bounds:[-500,-500,500,500]},features});
const path=y=>trace.map(p=>[p.x,y,p.x,7]);
const lanes=()=>['asphalt','verge','verge'].map((ink,i)=>({ink,run:0,path:path([0,3.5,-3.5][i])}));

test('Advanced includes the untraveled continuation, parallel road, ramp, paths and nearby buildings',async()=>{
  const {buildSurroundings}=await api;
  const features=[line('minor',[[-20,0],[170,0]]),line('minor',[[0,23],[130,23]]),
    line('motorway',[[80,0],[120,-25]],{ramp:1}),line('path',[[0,6],[150,6]]),
    line('service',[[70,0],[70,13]]),line('minor',[[800,20],[970,10]]),
    {layer:'building',type:3,tags:{render_height:18},parts:[[[20,20],[20,32],[30,32],[30,20]]]}];
  const result=buildSurroundings(trace,[],[tile(features),tile(features)]);
  assert.deepEqual(result.lines.map(r=>r.kind),['minor','minor','ramp','path','service']);
  assert.equal(result.lines[0].pts.at(-1)[0],170);
  assert.equal(result.areas.length,1);
  assert.equal(result.areas[0].height,18);
});

test('The side street only opens the adjacent estimated edge at a shared T-junction',async()=>{
  const {buildSurroundings,alignStreets}=await api;
  const area=buildSurroundings(trace,[],[tile([line('minor',[[0,0],[50,0],[100,0]]),line('service',[[50,0],[50,50]])])]);
  const context={area,trace,lanes:lanes()};
  alignStreets(context);
  assert.equal(context.lanes.length,4);
  assert.equal(context.lanes.filter(r=>r.ink==='verge'&&r.path[0][1]>0).length,2);
  assert.ok(context.lanes.some(r=>r.path[0][1]<0&&r.path.length===101));
  assert.ok(area.lines[0].covered[1]);
  assert.ok(!area.lines[1].covered[1]);
});

test('Bridges and disconnected crossings leave the route intact and tunnels stay below ground',async()=>{
  const {buildSurroundings,alignStreets}=await api;
  const area=buildSurroundings(trace,[],[tile([
    line('minor',[[0,0],[50,0],[100,0]]),
    line('primary',[[50,-30],[50,0],[50,30]],{brunnel:'bridge'}),
    line('primary',[[50,-70],[50,0],[50,70]],{brunnel:'tunnel'}),
    line('secondary',[[33,-40],[33,40]])])]);
  const context={area,trace,lanes:lanes()};
  alignStreets(context);
  assert.equal(area.lines.length,3);
  assert.ok(area.lines[1].bridge);
  assert.equal(context.lanes.length,3);
  assert.ok(context.lanes.every(row=>row.path.length===101));
});

test('Inventory-only mode retains cross streets even with no match on the traveled route',async()=>{
  const {buildSurroundings}=await api;
  const area=buildSurroundings(trace,[{kind:'S1400',pts:[[20,-50],[20,50]]}]);
  assert.equal(area.lines.length,1);
  assert.equal(area.vector,false);
  assert.deepEqual(buildSurroundings([],[],[]).lines,[]);
});

test('Tile boundary coverage includes nearby tiles without sending exact GPS points',async()=>{
  const {nearbyPlan}=await import('../advanced-map.mjs');
  const plan=nearbyPlan({lat:0,lon:0},[[0,0,0]]);
  assert.equal(plan.length,4);
  assert.equal(new Set(plan.map(t=>[t.x,t.y].join('/'))).size,4);
});

test('Malformed tile fields and third-party catalog redirects are rejected',async t=>{
  const {decodeTile}=await import('../vector-tile.mjs');
  const {surroundingTiles}=await api;
  assert.throws(()=>decodeTile(new Uint8Array([26,255,255,1]),{}, {},()=>{}));
  const urls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    urls.push(url);
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    return {ok:true,json:async()=>({tiles:['https://other.example/planet/test/{z}/{x}/{y}.pbf']})};
  });
  assert.deepEqual(await surroundingTiles([{}],{},new AbortController().signal),[]);
  assert.deepEqual(urls,['https://tiles.openfreemap.org/planet']);
});

test('A short inventory overlap cannot assign lanes to an entire adjacent street',async()=>{
  const {buildSurroundings}=await api;
  const street=tile([line('secondary',[[0,0],[100,0]])]);
  const profile={count:4,width:3.4,oneWay:false,reported:true};
  const brief=buildSurroundings(trace,[{pts:[[41,0],[59,0]],profile}],[street]);
  const full=buildSurroundings(trace,[{pts:[[0,0],[100,0]],profile}],[street]);
  assert.equal(brief.lines[0].profile,undefined);
  assert.equal(full.lines[0].profile.count,4);
});
