'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {decodePerception,BVPerceptionCapture,frameAt,perceptionFrameIndex,inferReplayTurns}=require('../perception-data');
const {classifyVehicleMotion,createVehicleMotion}=require('../vehicle-motion');
const schema={datatypes:{Pair:{type:'struct',members:[{name:'x',dataRef:'Float'},{name:'y',dataRef:'Float'}]}},interfaces:{sample:{events:{Point:{eventId:1,outputs:[{name:'p',dataRef:'Pair'}]}}}}};
test('embedded schema decoder reads big endian and requires exact bounded payload',()=>{
 const bytes=Buffer.alloc(8);bytes.writeFloatBE(12.5);bytes.writeFloatBE(-3.25,4);
 assert.deepEqual(decodePerception(schema,'sample','Point',bytes),{p:{x:12.5,y:-3.25}});
 assert.throws(()=>decodePerception(schema,'sample','Point',bytes.subarray(0,7)));
 assert.throws(()=>decodePerception(schema,'sample','Point',Buffer.alloc(9)));
 const bad=structuredClone(schema);bad.datatypes.Pair.members[0].dimension=1;bad.datatypes.Pair.members[0].arrayMinLength=bad.datatypes.Pair.members[0].arrayMaxLength=10000000;
 assert.throws(()=>decodePerception(bad,'sample','Point',bytes));
});
test('object joins require identical source timestamps and counts even when events arrive out of order',()=>{
 const c=new BVPerceptionCapture(),timestamp={seconds:1,nanoseconds:2};
 const rec={timestamp,eventDataQualifier:0,numberOfObjects:1,objectRecognitionInfo:[{objectID:7,statusMeasurement:0,classificationType:3,drivingTubeMapping:1,statusMovement:5,referencePoint:5}]};
 const pos={timestamp,eventDataQualifier:0,numberOfObjects:1,objectPositionInfo:[{positionX:20,positionY:-3,objectPositionInfoInvalidFlags:0}],objectDimensionInfo:[]};
 c.accept('ObjectPosition',pos,1000000);c.accept('ObjectRecognition',rec,1000010);
 c.accept('ObjectMovement',{timestamp,eventDataQualifier:0,numberOfObjects:1,objectMovementInfo:[{objectMovementInfoInvalidFlags:224,speedAbsoluteX:9,speedAbsoluteY:0,yawAngle:0}]},1000020);
 let data=c.finish([],1000000,3,[]);assert.equal(data.frames[0].o[0][11],9);
 const wrong=new BVPerceptionCapture();wrong.accept('ObjectPosition',{...pos,timestamp:{seconds:1,nanoseconds:3}},1000000);wrong.accept('ObjectRecognition',rec,1000010);
 assert.equal(wrong.finish([],1000000,3,[]).frames[0].o.length,0);
 const invalid=new BVPerceptionCapture();invalid.accept('ObjectPosition',{...pos,objectPositionInfo:[{...pos.objectPositionInfo[0],objectPositionInfoInvalidFlags:1}]},1000000);invalid.accept('ObjectRecognition',rec,1000010);
 assert.equal(invalid.finish([],1000000,3,[]).frames[0].o.length,0);
});
test('direction uses ground motion, not closing distance when passing slower cars',()=>{
 assert.equal(classifyVehicleMotion([1,15,3,3,1,5,null,5,4,2,1.5,5,0,0],40).direction,'same');
 assert.equal(classifyVehicleMotion([1,15,3,3,1,4,null,5,4,2,1.5,-15,0,3.14],40).direction,'oncoming');
 assert.equal(classifyVehicleMotion([1,15,3,3,1,0],40).known,false);
});
test('frame lookup cannot borrow future observations or hold stale traffic across gaps',()=>{
 const frames=[{t:1,o:[[1,10,0]],b:[]},{t:2,o:[[2,20,0]],b:[]}];
 assert.equal(frameAt(frames,.9),null);assert.equal(frameAt(frames,1.1).o[0][0],1);assert.equal(frameAt(frames,1.8),null);assert.equal(frameAt(frames,2).o[0][0],2);assert.equal(frameAt(frames,1).o[0][0],1);
});
test('both BVR parsers decode CRC checked perception across arbitrary chunk boundaries',()=>{
 const A=require('./fixtures/bvr'),{BvrParser,StreamingBvrParser}=require('../bvr-parser');
 const side={type:'struct',members:[{name:'invalid_flags',dataRef:'UInt8'},{name:'lane_existence_probability',dataRef:'Float'},{name:'lane_type_existence_probability',dataRef:'Float'},{name:'laneType',dataRef:'UInt8'}]};
 const source='de.bmw.environmentalmodel.Lanes',definition={schemaVersion:1,datatypes:{Side:side},interfaces:{[source]:{events:{LanesDetection:{eventId:32769,outputs:[{name:'eventDataQualifier',dataRef:'UInt8'},{name:'laneLeft',dataRef:'Side'},{name:'laneRight',dataRef:'Side'}]}}}}};
 const bytes=Buffer.alloc(21);for(const offset of [1,11]){bytes[offset]=0;bytes.writeFloatBE(.9,offset+1);bytes.writeFloatBE(.9,offset+5);bytes[offset+9]=4;}
 const event={type:'perception',schemaVersion:1,instanceId:1,majorVersion:1,serviceId:53252,eventId:32769,source,signal:'LanesDetection',payloadEncoding:'base64',payload:bytes.toString('base64')};
 const record=(t,e)=>A.record(2,t,Buffer.from(JSON.stringify(e))),bad=record(3,event);bad[20]^=1;
 const b=Buffer.concat([A.header(),record(1,{type:'perception-schema',definition}),record(2,event),bad,record(4,{...event,serviceId:61753})]);
 const p=new BvrParser(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));p.parse();const s=new StreamingBvrParser({});for(let i=0;i<b.length;i+=17)s.append(b.subarray(i,i+17));
 for(const parser of [p,s]){assert.equal(parser.perception.detected.length,1);assert.equal(parser.perception.detected[0].rightLane,'present');assert.equal(parser.perception.rejected,1);}
});
test('stale or invalid telemetry cannot paint blinkers or reconstruct a GPS road',()=>{
 const c=new BVPerceptionCapture();c.accept('LaneBoundaries',{eventDataQualifier:0,laneBoundaryFront:[],laneRecognitionFront:{}},1000000);
 const field={value:32,valid:true,sourceValid:false,atUs:1000000,ageUs:0};
 const data=c.finish([{atUs:1000000,fields:{latitude:field,longitude:field,blinker:{...field,value:'right'},speed:field}}],1000000,1,[]);
 assert.equal(data.gps.length,0);assert.equal(data.frames[0].indicator,'unknown');assert.equal(data.frames[0].v,null);
});
test('a valid latched turn signal persists until its recorded release',()=>{
 const c=new BVPerceptionCapture();c.accept('LaneBoundaries',{eventDataQualifier:0,laneBoundaryFront:[],laneRecognitionFront:{}},10000000);
 const blinker={value:'right',valid:true,sourceValid:true,latched:true,atUs:1000000,ageUs:9000000};
 assert.equal(c.finish([{atUs:10000000,fields:{blinker}}],0,20,[]).frames[0].indicator,'right');
});
test('merging a newer lane sample cannot extend an older traffic observation',()=>{
 const c=new BVPerceptionCapture();c.objects=[{atUs:0,o:[[7,20,0]]}];c.lanes=[{atUs:300000,b:[[0]],w:3.5}];
 const data=c.finish([],0,1,[]);
 assert.equal(frameAt(data.frames,.34).o.length,1);assert.equal(frameAt(data.frames,.64).o.length,0);
});
test('interpolation locates the next snapshot after expiry creates a filtered frame copy',()=>{
 const frames=[{t:1,objectT:1,laneT:0,o:[[1,30,0]],b:[[0]]},{t:1.1,o:[[1,29,0]],b:[]}];
 const f=frameAt(frames,1.05);assert.notEqual(f,frames[0]);assert.equal(f.b.length,0);
 assert.equal(frames[perceptionFrameIndex(frames,f.t)+1],frames[1]);assert.equal(perceptionFrameIndex(frames,.5),-1);
});
test('metadata limits fail explicitly instead of dropping route history or flickering',()=>{
 const c=new BVPerceptionCapture();
 for(let i=0;i<12001;i++)c._push(c.objects,{atUs:i*100000,o:[]});
 const data=c.finish([],0,2000,[]);assert.equal(data.limited,true);assert.equal(data.frames.length,0);assert(c.objects.length<=12000);
});
test('replay preserves sub-100 ms lane and adjacent traffic updates without duplicating object samples',()=>{
 const c=new BVPerceptionCapture();
 for(const [i,atUs] of [1000000,1060000,1120000].entries()){
  const timestamp={seconds:1,nanoseconds:i*60000000};
  c.accept('LaneBoundaries',{eventDataQualifier:0,laneBoundaryFront:[],laneRecognitionFront:{}},atUs);
  c.accept('ObjectPosition',{timestamp,eventDataQualifier:0,numberOfObjects:1,
   objectPositionInfo:[{positionX:14,positionY:4-i*.25,objectPositionInfoInvalidFlags:0}]},atUs+1000);
  c.accept('ObjectRecognition',{timestamp,eventDataQualifier:0,numberOfObjects:1,
   objectRecognitionInfo:[{objectID:7,statusMeasurement:1,classificationType:3}]},atUs+2000);
 }
 const data=c.finish([],1000000,1,[]);
 assert.equal(data.frames.length,6);
 assert.equal(frameAt(data.frames,.08).o[0][2],3.75);
 assert.equal(frameAt(data.frames,.14).o[0][2],3.5);
 assert.equal(createVehicleMotion(data).tracks.get(7).length,3);
 assert.equal(frameAt(data.frames,.50),null);
});
test('recorded boundary ends at its measured length and distinguishes a curb from paint',async()=>{
 const {sampleRecordedBoundary}=await import('../road-estimation.js');
 const dashed=sampleRecordedBoundary([0,8,3,0,0,0,11,1]);
 assert.equal(dashed.isEdge,false);
 assert.deepEqual([dashed.points[0].x,dashed.points[0].y],[8,3]);
 assert.equal(dashed.points.at(-1).x,19);
 assert.equal(dashed.points.filter(p=>p.painted).at(-1).s,11);
 assert.ok(dashed.points.some(p=>!p.painted&&p.s>3.5&&p.s<=9));
 const curb=sampleRecordedBoundary([0,8,3,0,.02,0,11,9]);
 assert.equal(curb.isEdge,true);
 assert.equal(curb.points.at(-1).s,11);
 assert.ok(curb.points.at(-1).y>3);
});
test('drive path starts in the car’s frame and blends into the estimate ahead',async()=>{
 const {anchorDrivePath}=await import('../road-estimation.js');
 assert.deepEqual(anchorDrivePath(0,{x:.2,y:1.4}),{x:0,y:0});
 assert.ok(anchorDrivePath(2,{x:2,y:1.4}).y<.1);
 assert.deepEqual(anchorDrivePath(8,{x:8,y:1.4}),{x:8,y:.7});
 assert.deepEqual(anchorDrivePath(16,{x:15,y:1.4}),{x:15,y:1.4});
});
test('confirmed lane changes curve from the car toward the destination without counting an existing shift twice',async()=>{
 const {laneChangeBend}=await import('../road-estimation.js');
 const left={side:'left',start:1,end:3};
 const bend=laneChangeBend(left,2,4,[0,0,1],20,1);
 assert.equal(bend(0),0);
 assert.equal(bend(10),1);
 assert.equal(bend(20),2);
 assert.equal(bend(30),2);
 assert.equal(laneChangeBend(left,2,4,[0,0,1],20,3)(20),0);
 assert.equal(laneChangeBend(left,3,4,null,20,0)(20),0);
 assert.equal(laneChangeBend({...left,side:'right'},2,4,null,20,0)(20),-4);
});
test('replay trajectory uses future turn and lane-change data while staying anchored',async()=>{
 const {createReplayTrajectory}=await import('../road-estimation.js');
 const gps=Array.from({length:101},(_,i)=>{
  const t=i/5;
  return [t,Math.min(t,8)*10,Math.max(0,t-8)*10];
 });
 const route=createReplayTrajectory({gps});
 const beforeTurn=route.pathAt(5);
 assert.deepEqual(beforeTurn[0],{x:0,y:0,s:0});
 assert.ok(beforeTurn.some(point=>point.x>25&&point.y>10));
 assert.deepEqual(route.pathAt(5),beforeTurn);

 const flat=gps.map(([t])=>[t,t*10,0]);
 const change={kind:'change',side:'left',start:5,end:8};
 const replay=createReplayTrajectory({gps:flat,events:[change,{...change,start:5.3,end:7.8}]});
 const beforeMerge=replay.pathAt(4);
 assert.ok(beforeMerge.at(-1).y>3.4&&beforeMerge.at(-1).y<3.6);
 const resolved=flat.map(([t,e])=>[t,e,3.5*Math.min(1,Math.max(0,(t-5)/3))]);
 const resolvedPath=createReplayTrajectory({gps:resolved,events:[change]}).pathAt(4);
 assert.ok(resolvedPath.at(-1).y>3.4&&resolvedPath.at(-1).y<3.6);
 const right=createReplayTrajectory({gps:flat,events:[{...change,side:'right'}]}).pathAt(4);
 assert.ok(right.at(-1).y< -3.4);
});
test('replay trajectory stops at a GPS gap without connecting unrelated fixes',async()=>{
 const {createReplayTrajectory}=await import('../road-estimation.js');
 const gps=[[0,0,0],[1,10,0],[2,20,0],[8,80,20],[9,90,20],[10,100,20]];
 const route=createReplayTrajectory({gps});
 assert.equal(route.pathAt(4),null);
 assert.equal(route.pathAt(1).at(-1).x,10);
 assert.deepEqual(route.pathAt(2),[{x:0,y:0,s:0}]);
});
test('lane look-ahead extends a boundary from an aligned later measurement and fills a short gap',async()=>{
 const {createReplayTrajectory,createLaneLookAhead}=await import('../road-estimation.js');
 const gps=Array.from({length:26},(_,i)=>[i/5,i*2,0]);
 const current=[0,0,2,0,0,0,20,2,7,0];
 const future=[0,0,2,0,0,0,30,2,7,0];
 const frames=[{t:1,laneT:1,b:[current]},{t:1.5,laneT:1.5,b:[]},{t:2.05,laneT:2.05,b:[future]}];
 const replay=createReplayTrajectory({gps});
 const lookAhead=createLaneLookAhead(frames,replay);
 const [{points:extension}]=lookAhead.at(1,[current]);
 assert.deepEqual(extension[0],{x:20,y:2});
 assert.ok(extension.at(-1).x>40);
 const [{points:gap}]=lookAhead.at(1.5,[]);
 assert.ok(gap[0].x>5&&gap.at(-1).x<=15);
 assert.ok(gap.every(point=>Math.abs(point.y-2)<1e-6));
 assert.deepEqual(current,[0,0,2,0,0,0,20,2,7,0]);
 assert.equal(lookAhead.at(4,[]).length,0);
});
test('lane look-ahead declines unmatched or misaligned observations',async()=>{
 const {createReplayTrajectory,createLaneLookAhead}=await import('../road-estimation.js');
 const replay=createReplayTrajectory({gps:Array.from({length:26},(_,i)=>[i/5,i*2,0])});
 const line=[0,0,2,0,0,0,20,2,7,0];
 for(const changes of [{2:5},{8:8}]){
  const future=Object.assign([...line],{6:30,...changes});
  const frames=[{t:1,b:[line]},{t:2.05,b:[future]}];
  const lookAhead=createLaneLookAhead(frames,replay);
  assert.deepEqual(lookAhead.at(1,[line]),[]);
  assert.deepEqual(lookAhead.at(1.5,[]),[]);
 }
});
test('turn reconstruction requires matching GPS course, speed, steering and indicator evidence',()=>{
 const gps=[],frames=[];
 for(let t=0;t<=24;t+=.1){gps.push([t,t>12?(t-12)*10:0,Math.min(t,12)*10]);frames.push({t,v:20,steering:t>=10&&t<=14?65:0,indicator:t>=9&&t<=14?'right':'off'});}
 const turns=inferReplayTurns(frames,gps,[]);assert.equal(turns.length,1);assert.equal(turns[0].side,'right');
 assert.equal(inferReplayTurns(frames.map(f=>({...f,steering:0})),gps,[]).length,0);
 assert.equal(inferReplayTurns(frames,gps.map(p=>[p[0],0,p[0]*10]),[]).length,0);
});
test('five seconds of overlapping observations reconstruct one partial lane across a slot change',async()=>{
 const {createReplayTrajectory,createLaneLookAhead}=await import('../road-estimation.js');
 const gps=Array.from({length:25},(_,i)=>[i/2,5*i,0]);
 const frames=Array.from({length:7},(_,t)=>({t,b:[[t<3?0:2,0,1.8,0,0,0,20,2,7,1]]}));
 const trajectory=createReplayTrajectory({gps});
 const lanes=createLaneLookAhead(frames,trajectory);
 const [line]=lanes.at(0,frames[0].b);
 assert.equal(line.points[0].x,20);
 assert.equal(line.points.at(-1).x,70);
 assert.ok(line.points.every((p,i,points)=>p.y===1.8&&(!i||p.x>points[i-1].x)));
 assert.deepEqual(lanes.at(0,frames[0].b),[line]);
});

test('GPS uses the source clock once per fix and rejects mismatched coordinate pairs',()=>{
 const c=new BVPerceptionCapture();
 const packet=(atUs,t,u=t)=>{
  const field=(value,stamp)=>({atUs:stamp,value,ageUs:atUs-stamp,valid:true,sourceValid:true});
  return {atUs,fields:{latitude:field(39,t),longitude:field(-77,u)}};
 };
 const rows=[packet(1030000,1000000),packet(1100000,1000000),packet(1220000,1200000),packet(1410000,1400000,1200000)];
 const {gps}=c.finish(rows,1000000,1,[]);
 assert.deepEqual(gps,[[0,0,0],[.2,0,0]]);
});

test('Direct lane observations outrank predictions without changing recorded geometry',()=>{
 const c=new BVPerceptionCapture();
 const lane={pointSegment1:{x:0,y:1.65},baseSegment1:{angle:0,curvature:.01},
  parametersSegment1:{curvatureChange:0,validLength:35},id:2,modelQualifier:0,existenceProbability:.9};
 const prop={color:1,typeInfo:{type:1,markingPattern:{markingPatternInvalidFlags:252,lengthMarking:2.9}}};
 for(const statusMeasurement of [2,4]){
  c.accept('LaneBoundaries',{eventDataQualifier:0,laneBoundaryFront:[{...lane,statusMeasurement}],
    laneBoundaryPropertiesFront:[prop]},statusMeasurement*10000);
 }
 const [a,b]=c.lanes.map(row=>row.b[0]);
 assert.deepEqual(a.slice(0,10),b.slice(0,10));
 assert.ok(a[10]>b[10]);
 assert.equal(a[11],2.9);
});
