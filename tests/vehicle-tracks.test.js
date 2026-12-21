const test=require('node:test'),assert=require('node:assert/strict');
const {classifyVehicleMotion}=require('../vehicle-motion');
const api=import('../vehicle-tracks.mjs');
function car({x=30,y=2,id=1,type=3,ref=8,yaw=0,v=5,status=255,l=5}={}){
 return [id,x,y,type,1,status,97,ref,l,1.8,1.5,v,0,yaw,1];
}
async function replay(observations){
 const nodes=observations.map(({t,angle=0,run=1,x=0,y=0},frame)=>({t,frame,run,angle,x,y,localS:t*10}));
 const frames=observations.map(({t,o,objectT=t,b,indicator})=>({t,objectT,b,indicator,o:o?[o]:[],v:25}));
 const source=JSON.stringify(frames);
 const tracks=(await api).prepareVehicleTracks(frames,nodes,classifyVehicleMotion);
 assert.equal(JSON.stringify(frames),source);
 return (i,t=frames[i].t,pose={},navigation)=>{
   const {x,y,angle:heading,run:id}=nodes[i];
   return tracks.at(frames[i].o[0],frames[i].objectT,t,{x,y,heading,id,s:t*10,...pose},navigation);
 };
}
test('a classification flicker and a brief reversed speed cannot flip a continuous car',async()=>{
 const rows=Array.from({length:25},(_,i)=>({t:i*.06,o:car({x:40-i*.3,v:i<4?-3:5,
   type:i<2?4:i<6?5:3,ref:5,l:i<2?8:5})}));
 const get=await replay(rows);
 for(let i=0;i<rows.length;i++){
  const a=get(i);assert.equal(a.model[3],3);assert.equal(a.model[8],5);
  assert.equal(a.key,get(0).key);assert(Math.abs(a.heading)<1e-5);
  assert(Math.abs(a.x-(42.5-i*.3))<1e-6);
 }
 const original=get(4, .26);get(20);get(0);assert.deepEqual(get(4,.26),original);
});
test('fitting in road coordinates retains a fixed object as the BMW turns',async()=>{
 const rows=Array.from({length:23},(_,i)=>{
   const angle=.025*i,x=i*.4,y=i*.03,c=Math.cos(angle),s=Math.sin(angle);
   return {t:i*.05,x,y,angle,o:car({x:(30-x)*c+(4-y)*s,y:(4-y)*c-(30-x)*s,yaw:-angle,v:0})};
 });
 const get=await replay(rows);
 const a=get(8,.425,{x:3.4,y:.255,heading:.2125});
 const c=Math.cos(.2125),s=Math.sin(.2125);
 assert(Math.abs(a.x*c-a.y*s+3.4-30)<1e-6);
 assert(Math.abs(a.x*s+a.y*c+.255-4)<1e-6);
 assert(Math.abs(a.heading+.2125)<1e-6);
});
test('a real anchor change is respected while a metadata-only change stays continuous',async()=>{
 for(const real of [true,false]){
  const rows=Array.from({length:19},(_,i)=>({t:i*.06,o:car({x:40+(real&&i>=10?5:0),ref:i<10?5:1,v:0})}));
  const get=await replay(rows);
  for(let i=0;i<rows.length;i++)assert(Math.abs(get(i).x-42.5)<1e-6);
 }
});
test('filter reduces one bad point without erasing a sustained lateral manoeuvre',async()=>{
 const rows=Array.from({length:45},(_,i)=>({t:i*.06,o:car({x:35,y:3*Math.min(1,Math.max(0,(i-8)/25))+(i===21?3:0)})}));
 const get=await replay(rows);
 assert(Math.abs(get(21).y-1.56)<.25);
 assert(Math.abs(get(0).y)<.08);assert(Math.abs(get(44).y-3)<.08);
});
test('a reused ID fades between incompatible positions and cannot join across silence or an odometry reset',async()=>{
 const rows=[{t:0,o:car()},{t:.06,o:car()},{t:.12,o:car({x:52})},{t:.18,o:car({x:52})},
  {t:.6,o:car({x:54})},{t:.66,run:2,o:car({x:52})}];
 const get=await replay(rows);
 assert.notEqual(get(1).key,get(2).key);assert.equal(get(1,.09).opacity,0);
 assert.equal(get(2).opacity,0);assert(get(3).opacity>0);
 assert(Math.abs(get(1,.09).x-30)<1e-8);assert(Math.abs(get(2).x-52)<1e-8);
 assert.notEqual(get(3).key,get(4).key);assert.notEqual(get(4).key,get(5).key);
});
test('repeated lane frames do not vote and non-vehicle reports are left alone',async()=>{
 const rows=[{t:0,o:car()},{t:.01,objectT:0,o:car()},{t:.02,objectT:0,o:car()},
 {t:.06,o:car({x:31,type:4})},{t:.12,o:car({x:32,type:4})},{t:.18,o:car({type:0})}];
 const get=await replay(rows);
 assert.equal(get(0).model[3],4);assert.equal(get(1).model[3],4);
 assert.deepEqual(get(0,.02),get(2));assert.equal(get(5),null);
});

// Express a road-space measurement in the turning car's local frame.
function inTurn({lateral=0,reported=0,forward=6,status=5,predicted=false}={}){
 return Array.from({length:31},(_,i)=>{
  const t=i*.05,angle=-.45*t,c=Math.cos(angle),s=Math.sin(angle);
  const x=4*t,y=-t*t,dx=52+forward*t-x,dy=3+lateral*t-y;
  const o=car({x:c*dx+s*dy,y:c*dy-s*dx,yaw:0,v:forward*c+reported*s,status});
  o[12]=reported*c-forward*s;
  if(predicted)o[14]=2;
  return {t,x,y,angle,o};
 });
}
test('unsupported lateral drift and ego yaw leave a car on its incoming line without stopping its forward travel',async()=>{
 const get=await replay(inTurn({lateral:2}));
 const a=get(0),b=get(30);
 assert(Math.abs(a.world.y-b.world.y)<1e-6);
 assert(Math.abs(b.world.x-a.world.x-9)<1e-6);
 assert(Math.abs(b.world.angle-a.world.angle)<1e-6);
 assert(Math.abs(b.y-a.y)>10);
});
test('sustained ground motion allows a lane change or crossing, prediction alone does not',async()=>{
 for(const [speed,status] of [[2,5],[-5,6]]){
  const get=await replay(inTurn({lateral:speed,reported:speed,status}));
  assert(Math.abs(get(30).world.y-get(0).world.y-1.5*speed)<1e-6);
 }
 const prediction=await replay(inTurn({lateral:2,reported:2,predicted:true}));
 assert(Math.abs(prediction(30).world.y-prediction(0).world.y)<1e-6);
});
test('a late bearing change cannot pull an outgoing track around the corner',async()=>{
 const rows=inTurn({lateral:1.8,reported:0});
 for(const {o} of rows.slice(-4))o[12]+=2;
 const get=await replay(rows);
 assert(Math.abs(get(30).world.y-get(0).world.y)<1e-6);
});
test('an unpaired final report remains fixed in the scene as the camera turns',async()=>{
 const get=await replay([{t:0,o:car({x:25,y:3,v:0})}]);
 const a=get(0),b=get(0,.18,{x:2,y:1,heading:-.4});
 const c=Math.cos(-.4),s=Math.sin(-.4);
 assert(Math.abs(2+c*b.x-s*b.y-a.x)<1e-6);
 assert(Math.abs(1+s*b.x+c*b.y-a.y)<1e-6);
 assert(Math.abs(b.heading-.4-a.heading)<1e-6);
});
test('parked tracks keep the map correction from the start of the turn',async()=>{
 const rows=inTurn({lateral:2,forward:0,status:2});
 const get=await replay(rows),nav={at:(_,s)=>({east:2+s*.1,north:3-s*.2})};
 for(const i of [30,4,20,0]){
  const {t,angle,x,y}=rows[i],offset=nav.at(1,t*10);
  const a=get(i,t,{navigation:{x:x+offset.east,y:y+offset.north}},nav);
  assert(Math.abs(x+offset.east+Math.cos(angle)*a.x-Math.sin(angle)*a.y-54)<1e-6);
  assert(Math.abs(y+offset.north+Math.sin(angle)*a.x+Math.cos(angle)*a.y-6)<1e-6);
  assert.equal(a.world.localS,0);
 }
});

// A shallow, four-second lane change. Both steering lobes are below
// the turn threshold. The reported bearing error increases with yaw.
function mergeRows(sign,{speed=0,late=false,straight=false}={}){
 return Array.from({length:141},(_,i)=>{
  const t=i*.05,u=Math.max(0,Math.min(1,(t-1.5)/4)),x=t*20;
  const offset=sign*3.6*(u-Math.sin(2*Math.PI*u)/(2*Math.PI));
  const y=straight?0:offset;
  const angle=straight?0:Math.atan(sign*.045*(1-Math.cos(2*Math.PI*u)));
  const c=Math.cos(angle),s=Math.sin(angle);
  const mid=(u>=.5?sign*3.6:0)-offset;
  const b=[[0,0,mid+1.8],[1,0,mid-1.8]];
  const forward=late?-10:13;
  const dx=(late?215:95)+forward*t-x,dy=3.6-y+speed*t+35*angle;
  const o=car({x:c*dx+s*dy,y:c*dy-s*dx,v:c*forward+s*speed,yaw:-angle});
  o[12]=c*speed-s*forward;
  return {t,x,y,angle,b,indicator:sign>0?'left':'right',o:late&&t<3?null:o};
 });
}
test('a gentle merge holds traffic across both steering lobes, in either direction',async()=>{
 for(const sign of [-1,1]){
  const get=await replay(mergeRows(sign));
  for(let i=0;i<=140;i++){
   const a=get(i).world;
   assert(Math.abs(a.y-3.6)<.02);
   assert(Math.abs(a.x-(95+13*i*.05))<1e-5);
  }
  const middle=get(63);get(139);get(0);assert.deepEqual(get(63),middle);
 }
});
test('an oncoming car acquired mid-merge uses the settled end of its track',async()=>{
 const get=await replay(mergeRows(-1,{late:true}));
 for(let i=60;i<=140;i++)assert(Math.abs(get(i).world.y-3.6)<.02);
});
test('consistent measured lateral travel of another car survives the merge',async()=>{
 const get=await replay(mergeRows(1,{speed:-1.2}));
 assert(Math.abs(get(110).world.y-get(30).world.y+4.8)<.05);
});
test('signal and stripe reassignment alone cannot freeze traffic on a straight path',async()=>{
 const rows=mergeRows(-1,{straight:true});
 for(const r of rows)r.o[2]+=r.t;
 const get=await replay(rows);
 assert(Math.abs(get(100).world.y-get(40).world.y-3)<1e-6);
});
test('releasing the merge hold blends map offsets without replaying old alignment changes',async()=>{
 const rows=mergeRows(1),get=await replay(rows);
 const nav={at:(_,s)=>({east:0,north:s>20&&s<50?4:0})};
 for(let i=125;i<=139;i++){
  const {x,y,t}=rows[i];
  const result=get(i,t,{navigation:{x,y}},nav);
  assert(Math.abs(y+result.y-3.6)<.02);
  assert.equal((await api).trackOffset(result.world,nav.at).north,0);
 }
});
