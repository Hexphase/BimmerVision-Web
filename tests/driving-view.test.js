const test=require('node:test'),assert=require('node:assert/strict');
const {BVDrivingView}=require('../driving-view');
const {BimmerVisionPlayer}=require('../player');
function panel(){const nodes={};return {dataset:{},querySelector(s){return nodes[s] ||= {textContent:'',hidden:false,addEventListener(){}};}};}
const parser={telemetryRecords:[],perception:{finish:()=>({gps:[],frames:[{t:0,o:[[1,30,0]],b:[],lead:1}]})}};
test('driving panel follows playback time, labels feet, and disposes abandoned scene loads',async()=>{
 let resolve,disposed=0,times=[];
 const p=panel(),view=new BVDrivingView(p,()=>new Promise(r=>{resolve=r;}));
 const pending=view.load(parser,{startMonotonicUs:0});view.setTime(4);view.reset();
 resolve({createDrivingScene:async()=>{throw Error('abandoned load must not construct a scene');}});await pending;assert.equal(p.dataset.state,'empty');
 view.loader=async()=>({createDrivingScene:async()=>({dispose(){disposed++;},setView(){},setTime(t){times.push(t);return {o:[[1,30,0]],b:[],lead:1};}})});
 await view.load(parser,{});view.setTime(8);assert.equal(view.distance.textContent,'98 ft ahead');assert.equal(times.at(-1),8);
 view.setTime(2);assert.equal(times.at(-1),2);view.reset();assert.equal(disposed,1);
});
test('unsupported metadata and WebGL failures are isolated from video',async()=>{
 const view=new BVDrivingView(panel(),async()=>{throw Error('WebGL unavailable');});
 await view.load({telemetryRecords:[]},{});assert.equal(view.panel.dataset.state,'unavailable');
 await view.load(parser,{});assert.equal(view.panel.dataset.state,'unavailable');assert.match(view.message.textContent,/Video playback is still available/);
});
test('player sends seeks and playback HUD ticks to its driving view',()=>{
 const p=Object.create(BimmerVisionPlayer.prototype),times=[];
 Object.assign(p,{parser:{getTelemetryAtTime:()=>({})},hud:{},manifest:{startMonotonicUs:0},currentTime:4,drivingView:{setTime:t=>times.push(t)}});
 p._updateTelemetryHud();p.currentTime=1;p._updateTelemetryHud();assert.deepEqual(times,[4,1]);
});
test('a scene that finishes constructing after a recording switch is immediately disposed',async()=>{
 let complete,disposed=0;
 const view=new BVDrivingView(panel(),async()=>({createDrivingScene:()=>new Promise(r=>{complete=r;})}));
 const pending=view.load(parser,{});await Promise.resolve();await Promise.resolve();view.reset();
 complete({dispose(){disposed++;}});await pending;assert.equal(disposed,1);assert.equal(view.scene,null);assert.equal(view.panel.dataset.state,'empty');
});
test('native metadata reads abort independently when the selected recording changes',async()=>{
 let signal;global.bvFetch=(_url,options)=>{signal=options.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('Aborted'))));};
 const view=new BVDrivingView(panel()),pending=view.loadSource('/recording/capture.bvr',{});view.reset();await pending;
 assert.equal(signal.aborted,true);assert.equal(view.panel.dataset.state,'empty');delete global.bvFetch;
});

test('driving view renders from recording time alone',()=>{
  const view=new BVDrivingView(panel()),calls=[];
  view.scene={setTime:(...args)=>{calls.push(args);}};
  view.setTime(6.1);view.setTime(6.2);
  assert.deepEqual(calls,[[6.1],[6.2]]);
});

test('Drive and Map follow the app palette even when the device uses the opposite theme',async()=>{
 const p=panel(),themes=[],angles=[],maps=[];
 let change,mutation;
 const style={backgroundColor:'rgb(23, 23, 25)',colorScheme:'normal'};
 const media={matches:true,addEventListener(type,listener){assert.equal(type,'change');change=listener;}};
 p.ownerDocument={defaultView:{
   matchMedia:()=>media,getComputedStyle:()=>style,
   MutationObserver:class {constructor(fn){mutation=fn;} observe(){}}
 }};
 const view=new BVDrivingView(p,async()=>({createDrivingScene:async()=>({
   dispose(){},setTime(){},setTheme:t=>themes.push(t),setView:a=>angles.push(a)
 })}));
 assert.equal(p.dataset.appearance,'dark');
 view.streetMap={setTheme:t=>maps.push(t)};
 await view.load(parser,{});view.setTime(34.16);
 media.matches=false;change();
 assert.deepEqual(themes,['dark']);
 style.backgroundColor='rgb(242, 245, 250)';mutation();
 assert.equal(p.dataset.appearance,'light');
 assert.equal(view.time,34.16);
 view.reset();await view.load(parser,{});
 assert.deepEqual(themes,['dark','light','light']);
 assert.deepEqual(maps,['light']);
 assert.deepEqual(angles,['perspective','perspective']);
});

test('explicit playback themes and inherited color schemes take priority over background colors',()=>{
 const p=panel(),app={dataset:{theme:'light'}};
 let changed;
 p.closest=()=>app;
 p.ownerDocument={defaultView:{
   getComputedStyle:()=>({backgroundColor:'rgb(255, 255, 255)',colorScheme:'dark'}),
   MutationObserver:class {constructor(fn){changed=fn;} observe(){}}
 }};
 const view=new BVDrivingView(p);
 assert.equal(view.theme,'light');
 delete app.dataset.theme;changed();
 assert.equal(view.theme,'dark');
});

test('Drive contains the reconstruction switch and camera toggle and Map owns the road overlay',()=>{
 const html=require('node:fs').readFileSync(require.resolve('../player.html'),'utf8');
 const drive=html.split('<section id="drivingViewPanel"')[1].split('</section>')[0];
 const map=html.split('<section id="mapPreview"')[1].split('</section>')[0];
 assert.doesNotMatch(drive,/section-header|<select|bv-track-list|bv-road-map/);
 assert.deepEqual([...drive.matchAll(/<button[^>]*>([^<]+)/g)].map(m=>m[1]),['Standard','Advanced','Top down']);
 assert.match(drive,/class="driving-stage"[\s\S]+class="bv-switch"/);
 assert.match(map,/class="live-map-box"[\s\S]+id="bv-road-map"[\s\S]+id="playbackMapCanvas"/);
});

test('playback and seeking keep the same 3D scene while Advanced is loading',()=>{
 const source=require('node:fs').readFileSync(require.resolve('../advanced-controls.js'),'utf8');
 const Context=require('node:vm').runInNewContext(source+'\nDrivingContext');
 const view=new BVDrivingView(panel());
 const context=view.context=Object.create(Context.prototype);
 const scene=view.scene={setTime(){},dispose(){}};
 let resets=0;
 Object.assign(context,{active:true,map:{},geo:null,advanced:{},reset(){resets++}});
 for(const t of [1,1.05,29])view.setTime(t);
 assert.equal(resets,0);
 assert.equal(view.scene,scene);
 assert.equal(view.time,29);
 // The next playback tick should use the new road data without reloading.
 context.geo={lanes:[{}],at:()=>null,area:{lines:[{}]}};
 view.setTime(29.05);
 assert.equal(context.advanced.title,'Estimated road');
 assert.equal(view.scene,scene);
});

test('Advanced puts routine road information on the control and keeps the stage clear',()=>{
 const source=require('node:fs').readFileSync(require.resolve('../advanced-controls.js'),'utf8');
 const Context=require('node:vm').runInNewContext(source+'\nDrivingContext');
 const panel=Object.create(Context.prototype);
 Object.assign(panel,{active:true,map:{},box:{hidden:true},info:{hidden:true,textContent:''},advanced:{},
   geo:{area:{lines:[{}]},lanes:[{}],at:()=>({run:0,localS:10})}});
 panel.draw(0);
 assert.equal(panel.info.hidden,true);
 assert.equal(panel.info.textContent,'');
 panel.coverage=new Map([[0,[{through:3,path:[[0,0,0],[20,0,20]]}]]]);
 panel.draw(1);
 assert.match(panel.advanced.title,/3 through lanes/);
 assert.equal(panel.info.hidden,true);
});

test('Drive shows lead data without duplicating the status bar or adding estimate captions',()=>{
 const p=panel(),view=new BVDrivingView(p);
 view.scene={
  setTime:()=>({lead:1,o:[[1,30,0]]}),
  inspect:()=>({world:{context:{label:'Possible split'}},turnEstimate:{width:3.5},
   estimates:[{side:1}],lamps:{turn:'right',braking:true},mirrors:[false,false],echoes:[]})
 };
 view.setTime(40);
 assert.equal(view.distance.textContent,'98 ft ahead');
 for(const id of ['history','estimated','turn','brake','mirror','sonar']){
  assert.equal(p.querySelector('.bv-'+id).textContent,'');
 }
 const html=require('node:fs').readFileSync(require.resolve('../player.html'),'utf8');
 const drive=html.split('<section id="drivingViewPanel"')[1].split('</section>')[0];
 assert.doesNotMatch(drive,/bv-(lights|turn|brake|mirror|sonar|history|estimated)|possible split|turn estimate/i);
 for(const id of ['blinkerLeft','blinkerRight','brakePedalCard'])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/class="driving-readout">\s*<span class="driving-distance"><\/span>\s*<div class="vehicle-indicators"/);
});
test('Driving View accepts a GPS-only track but rejects limited or single-point metadata',async()=>{
 const tracks=[];
 const view=new BVDrivingView(panel(),async()=>({createDrivingScene:async(_,data)=>{
  tracks.push(data.gps);
  return {dispose(){},setTime(){return {}}};
 }}));
 view.allowGPSOnly=true;
 const gps=[{t:0,lat:40,lon:-75},{t:1,lat:40.0001,lon:-75}];
 const load=(gps,limited)=>view.load({perception:{finish:()=>({frames:[],gps,limited})}},{});
 await load(gps,false);
 assert.ok(view.scene);
 await load(gps,true);
 await load(gps.slice(0,1),false);
 assert.deepEqual(tracks,[gps]);
 assert.equal(view.panel.dataset.state,'unavailable');
});
