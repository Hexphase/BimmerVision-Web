const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup({navigator,qrStart,directoryPicker,driveClient,driveSource,handoffHash,remoteConnect,groupDrives,savedOrigin}={}){
 const nodes={};function node(id){return nodes[id]||(nodes[id]={id,cloneNode(){delete nodes[id];return node(id);},replaceWith(){},disabled:false,hidden:false,files:[],value:'',listeners:{},addEventListener(n,f){this.listeners[n]=f;},focus(){},click(){this.clicked=(this.clicked||0)+1;},showModal(){this.open=true;},close(){this.open=false;}});}
 const windowListeners={};let load,options,paused=0,cancelled=0,closed=0;const source={kind:'usb',readOnly:true,name:'Drive',fetch:()=>{assert.equal(options.signal.aborted,false);},close(){closed++;}};
 const manager={source:null,setSource(s){if(this.source!==s)this.source?.close?.();this.source=s;this.listener?.(s);},subscribe(f){this.listener=f;}};
 const document={body:{dataset:{}},getElementById:node,querySelector:()=>node('shell'),addEventListener:(event,f)=>{load=f;}};
 const window={navigator,BVGoogleDriveAccount:new(require('../google-drive-backup').DriveAccount)(),BV_GOOGLE_DRIVE_CONFIG:{clientId:'test.apps.googleusercontent.com'},showDirectoryPicker:directoryPicker,BVSourceManager:manager,player:{pause:()=>paused++,cancelLoad:()=>cancelled++},addEventListener:(n,f)=>{windowListeners[n]=f;},dispatchEvent(){}};
 const sandbox={setTimeout,clearTimeout,Response,DriveGrouper:{group:groupDrives||(()=>[])},history:{replaceState(){}},BVRemoteSource:{parseInput:require('../remote-source').parseInput,connect:remoteConnect,savedOrigin:()=>savedOrigin},BVCarHandoff:require('../car-handoff'),BVGoogleDriveClient:driveClient,BVGoogleDriveSource:driveSource,BVQRScanner:{start:qrStart},DOMException,document,window,AbortController,Event,URLSearchParams,location:{search:'',pathname:'/',hash:handoffHash||'',origin:'https://bimmervision.app'},BVLocalSource:{fromDroppedFolder:async(dir,o)=>{options=o;return source;},fromFiles:async(files,o)=>{options=o;return source;},fromDirectoryHandle:async(handle,o)=>{options=o;return source;}},console};
 vm.runInNewContext(fs.readFileSync(require.resolve('../source-controller'),'utf8'),sandbox);load();return {node,manager,source,window,windowListeners,options:()=>options,counts:()=>({paused,cancelled,closed})};
}
test('accepting a USB source leaves its cancellation signal live while showing the player',async()=>{const s=setup();s.node('usbFolderInput').files=[{}];await s.node('usbFolderInput').listeners.change();assert.equal(s.manager.source,s.source);assert.equal(s.options().signal.aborted,false);assert.equal(s.node('sourceScreen').hidden,true);assert.equal(s.node('shell').hidden,false);s.source.fetch();});
test('opening and cancelling the source picker preserves paused playback',async()=>{const s=setup();s.manager.source=s.source;s.node('changeSourceBtn').listeners.click();assert.equal(s.node('shell').hidden,true);assert.equal(s.counts().paused,1);assert.equal(s.counts().cancelled,0);s.node('returnToRecordingsBtn').listeners.click();assert.equal(s.node('shell').hidden,false);assert.equal(s.manager.source,s.source);});
test('returning from source selection focuses the visible menu control when source action is inside a closed menu',()=>{
 const s=setup();let focused=false;
 s.node('changeSourceBtn').closest=()=>({open:false,querySelector:()=>({focus(){focused=true;}})});
 s.node('returnToRecordingsBtn').listeners.click();assert.equal(focused,true);
});
test('a cancelled first camera request cannot abort the next camera scan',async()=>{
 const pending=[];const s=setup({qrStart:(video,options)=>new Promise((resolve,reject)=>{pending.push({resolve,reject,signal:options.signal});options.signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});})});
 const first=s.node('scanQrBtn').listeners.click();const second=s.node('scanQrBtn').listeners.click();await first;
 assert.equal(pending[1].signal.aborted,false);assert.equal(s.node('qrCameraPanel').hidden,false);pending[1].resolve(()=>{});await second;
});
test('BFCache navigation keeps the selected source usable while a real unload closes it',()=>{const s=setup();s.manager.source=s.source;s.windowListeners.pagehide({persisted:true});assert.equal(s.counts().closed,0);s.windowListeners.pagehide({persisted:false});assert.equal(s.counts().closed,1);});
test('opening USB recordings uses only the read-only input',async()=>{
 let calls=0;const s=setup({directoryPicker:()=>{calls++;}});
 s.node('openUsbBtn').listeners.click();
 assert.equal(s.node('usbInstructions').open,true);
 s.node('usbFolderInput').files=[{}];await s.node('usbFolderInput').listeners.change();
 assert.equal(calls,0);assert.equal(s.manager.source,s.source);
});
test('One Google sign-in click connects Drive and disconnecting closes the source',async()=>{let connected=0,closed=0;const drive={kind:'drive',readOnly:true,account:{emailAddress:'driver@example.com'},close(){closed++;}};const s=setup({driveClient:{connect:async()=>{connected++;return {close(){}};}} ,driveSource:{fromClient:async()=>drive}});assert.equal(connected,0);await s.node('connectGoogleDriveBtn').listeners.click();assert.equal(connected,1);assert.equal(s.manager.source,drive);assert.match(s.node('googleDriveStatus').textContent,/driver@example.com/);s.node('disconnectGoogleDriveBtn').listeners.click();assert.equal(closed,1);assert.equal(s.node('sourceScreen').hidden,false);assert.equal(s.node('returnToRecordingsBtn').hidden,true);});
test('fragment phone handoff pairs by POST without constructing query credentials',async()=>{let input,options;const source={kind:'car',readOnly:false,close(){}};const s=setup({handoffHash:'#car='+encodeURIComponent('http://192.168.1.10:8765')+'&code=12345678&backup=1',remoteConnect:async(value,o)=>{input=value;options=o;return source;}});await new Promise(resolve=>setImmediate(resolve));assert.equal(input,'http://192.168.1.10:8765');assert.equal(options.code,'12345678');assert.equal(s.node('carFallbackLink').href,'http://192.168.1.10:8765/');assert.equal(s.node('carCode').value,'');assert.equal(s.manager.source,source);assert.equal(s.node('phoneBackupInstructions').hidden,false);});
test('selected-clip handoff opens backup dialog after pairing without starting upload or consent',async()=>{const clip='12345678-1234-1234-1234-123456789abc',opened=[];const car={kind:'car',readOnly:false,fetch:async()=>{},close(){}};const s=setup({handoffHash:'#car='+encodeURIComponent('http://192.168.1.10:8765')+'&code=12345678&backup=1&clip='+clip,remoteConnect:async()=>car});s.manager.ready=Promise.resolve();s.node('carCode').value='';s.window.BVGoogleDriveBackupUI={open:id=>opened.push(id)};await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(opened,[clip]);assert.equal(s.node('carCode').value,'');});
test('whole-drive handoff resolves the paired library group and opens explicit drive consent only',async()=>{const id='12345678-1234-1234-1234-123456789abc',other='22345678-1234-1234-1234-123456789abc',opened=[],recordings=[{id,complete:true},{id:other,complete:true}],car={kind:'car',readOnly:false,fetch:async()=>new Response(JSON.stringify({recordings})),close(){}};const s=setup({handoffHash:'#car='+encodeURIComponent('http://192.168.1.10:8765')+'&code=12345678&backup=1&drive='+id,remoteConnect:async()=>car,groupDrives:values=>[{title:'Morning drive',segments:values.map(clip=>({clip}))}]});s.window.BVGoogleDriveBackupUI={openDrive:(ids,label)=>opened.push({ids:Array.from(ids),label})};await new Promise(r=>setImmediate(r));assert.deepEqual(opened,[{ids:[id,other],label:'Morning drive'}]);assert.equal(s.node('carCode').value,'');});
test('Google source popup wait is immediate, cancellable and cannot open duplicate windows',async()=>{let finish,calls=0,closed=0;const s=setup({driveClient:{connect(){calls++;return new Promise(r=>finish=r);}},driveSource:{fromClient(){throw Error('Cancelled client must not be used');}}});const pending=s.node('connectGoogleDriveBtn').listeners.click();assert.match(s.node('connectGoogleDriveBtn').textContent,/Opening Google sign-in/);assert.match(s.node('googleDriveStatus').textContent,/Opening Google sign-in/);await s.node('connectGoogleDriveBtn').listeners.click();assert.equal(calls,1);s.node('cancelSourceWork').listeners.click();finish({close(){closed++;}});await pending;assert.equal(closed,1);assert.equal(s.node('connectGoogleDriveBtn').disabled,false);assert.equal(s.manager.source,null);});
test('changing the Google account also shows popup feedback and restores controls after failure',async()=>{let fail;const s=setup({driveClient:{connect:()=>new Promise((resolve,reject)=>fail=reject)}});const button=s.node('changeGoogleDriveAccountBtn'),pending=button.listeners.click({currentTarget:button});assert.match(button.textContent,/Opening Google sign-in/);assert.equal(button.disabled,true);fail(Error('Google sign-in window was blocked'));await pending;assert.equal(button.disabled,false);assert.match(s.node('sourceError').textContent,/blocked/);assert.equal(s.node('sourceError').hidden,false);assert.match(s.node('googleDriveStatus').textContent,/did not finish/);});
test('USB scan has visible progress, cancels without a late selection and can retry',async()=>{
 const s=setup(),field=s.node('usbFolderInput');field.files=[{}];
 const pending=field.listeners.change();
 assert.equal(s.node('usbScan').open,true);
 s.options().onProgress({phase:'catalog',completed:1,total:3,found:1});
 assert.match(s.node('usbScanCount').textContent,/1 of 3/);
 assert.equal(s.node('scanProgress').value,33);
 s.node('cancelUsbScan').listeners.click();
 await pending;
 assert.equal(s.node('usbScan').open,false);
 assert.equal(s.manager.source,null);
 field.listeners.click();
 await field.listeners.change();
 assert.equal(s.manager.source,s.source);
 assert.equal(s.node('usbScan').open,false);
});
test('USB invalid selection offers a retry without replacing an open library',async()=>{
 const s=setup(),field=s.node('usbFolderInput');
 const original=s.manager.source={kind:'drive'};
 field.files=[{}];s.source.recordingCount=0;s.source.warnings=[];
 await field.listeners.change();
 assert.equal(s.manager.source,original);
 assert.equal(s.node('usbScan').open,false);
 assert.equal(s.node('usbInstructions').open,true);
 assert.match(s.node('usbPickerStatus').textContent,/No complete recordings/);
});
test('iOS file selection accepts input before change once and resets for a retry',async()=>{
 const s=setup(),field=s.node('usbFilesInput');
 s.node('openUsbBtn').listeners.click();
 field.files=[{name:'manifest.json'},{name:'capture.bvr'}];
 await field.listeners.input();
 assert.equal(s.manager.source,s.source);
 const signal=s.options().signal;
 await field.listeners.change();
 assert.equal(s.options().signal,signal);
 field.listeners.click();
 await field.listeners.change();
 assert.notEqual(s.options().signal,signal);
});
test('USB controls recover if Safari refuses the progress dialog',async()=>{
 const s=setup(),field=s.node('usbFolderInput');
 s.node('usbScan').showModal=()=>{throw new Error('Cannot open dialog');};
 field.files=[{}];
 await field.listeners.change();
 assert.equal(s.node('openUsbBtn').disabled,false);
 assert.equal(s.node('usbInstructions').open,true);
});
test('missing files and cancelled folder leave the picker usable with the current library intact',async()=>{
 const s=setup(),field=s.node('usbFilesInput');
 const original=s.manager.source={kind:'usb'};
 s.node('openUsbBtn').listeners.click();
 assert.equal(s.node('resumeUsb').hidden,false);
 s.node('usbFolderInput').listeners.cancel();
 assert.match(s.node('usbPickerStatus').textContent,/cancelled/);
 field.files=[{name:'capture.bvr'}];
 await field.listeners.change();
 assert.match(s.node('usbPickerStatus').textContent,/Missing recording files/);
 assert.equal(s.manager.source,original);
 assert.equal(s.node('usbInstructions').open,true);
 assert.equal(s.node('openUsbBtn').disabled,false);
});
test('Files returns a selection without input or change',async()=>{
 const s=setup(),field=s.node('usbFolderInput');
 s.node('openUsbBtn').listeners.click();
 field.listeners.click();
 assert.match(s.node('usbPickerStatus').textContent,/Waiting/);
 field.files=[{}];
 await s.windowListeners.focus();
 await Promise.resolve();
 assert.equal(s.manager.source,s.source);
});
test('a silent picker can be reset and late events cannot open the previous selection',async()=>{
 const s=setup(),field=s.node('usbFolderInput');
 s.node('openUsbBtn').listeners.click();
 field.listeners.click();
 s.node('usbReset').listeners.click();
 assert.notEqual(s.node('usbFolderInput'),field);
 field.files=[{}];
 await field.listeners.change();
 assert.equal(s.manager.source,null);
 const next=s.node('usbFolderInput');
 next.listeners.click();
 next.files=[{}];
 await next.listeners.change();
 assert.equal(s.manager.source,s.source);
});
test('a directory entry alone is sufficient when the picker has no flat file list',async()=>{
 const s=setup(),field=s.node('usbFolderInput');
 field.listeners.click();
 field.webkitEntries=[{isDirectory:true}];
 await s.windowListeners.focus();
 assert.equal(s.manager.source,s.source);
});
test('an empty change can be followed by a delayed USB file list',async()=>{
 const s=setup(),field=s.node('usbFolderInput');
 field.listeners.click();
 field.listeners.change();
 assert.equal(s.node('usbRecovery').hidden,false);
 field.files=[{}];
 await s.windowListeners.focus();
 assert.equal(s.manager.source,s.source);
 assert.equal(s.node('usbRecovery').hidden,true);
});
test('iPhones and desktop-mode iPads warn about copying the library before selection',()=>{
 for(const navigator of [{userAgent:'iPhone'},{userAgent:'Macintosh',maxTouchPoints:5}]){
  const s=setup({navigator});
  s.node('openUsbBtn').listeners.click();
  assert.match(s.node('usbPickerStatus').textContent,/temporary storage/);
  assert.match(s.node('usbInstructionsText').textContent,/root/);
 }
});
test('root button retries with a fresh folder picker and ignores the previous result',async()=>{
 const s=setup();
 s.node('openUsbBtn').listeners.click();
 const button=s.node('usbFolderChoice');
 button.listeners.click();
 const first=s.node('usbFolderInput');
 assert.equal(first.clicked,1);
 button.listeners.click();
 const second=s.node('usbFolderInput');
 assert.notEqual(first,second);
 assert.equal(second.clicked,1);
 first.files=[{}];
 await first.listeners.change();
 assert.equal(s.manager.source,null);
 second.files=[{}];
 await second.listeners.change();
 assert.equal(s.manager.source,s.source);
});

test('on entry only a saved tab session reconnects and Home stays visible', async()=>{
 const calls=[],car={kind:'car',readOnly:false,close(){}};
 const s=setup({savedOrigin:'https://10.0.0.2:8766',remoteConnect:async(origin,options)=>{
  calls.push([origin,options.resumeOnly,options.code]);return car;
 }});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,[['https://10.0.0.2:8766',true,undefined]]);
 assert.equal(s.manager.source,car);
 assert.equal(s.node('sourceScreen').hidden,false);
 assert.equal(s.node('carCode').value,'');
});

test('choosing USB stops an in-flight resume and ignores a late BMW response',async()=>{
 let finish,closed=false,signal;
 const s=setup({savedOrigin:'https://10.0.0.2:8766',remoteConnect:(_,o)=>new Promise(resolve=>{signal=o.signal;finish=resolve;})});
 s.node('openUsbBtn').listeners.click();
 assert.equal(signal.aborted,true);
 s.node('usbFolderInput').files=[{}];await s.node('usbFolderInput').listeners.change();
 finish({kind:'car',close(){closed=true;}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(closed,true);
 assert.equal(s.manager.source,s.source);
});

test('Drive shows determinate progress and cancel leaves the previous source open',async()=>{
 let finish,closed=false;
 const s=setup({driveClient:{connect:async()=>({close(){}})},driveSource:{fromClient:(_,o)=>new Promise(resolve=>{
  o.onProgress({completed:2,total:5,message:'Reading Google Drive library'});finish=resolve;
 })}});
 s.manager.source=s.source;
 const pending=s.node('connectGoogleDriveBtn').listeners.click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(s.node('usbScan').open,true);
 assert.match(s.node('usbScanTitle').textContent,/Google Drive/);
 assert.equal(s.node('scanProgress').value,40);
 s.node('cancelUsbScan').listeners.click();
 finish({kind:'drive',close(){closed=true;}});
 await pending;
 assert.equal(closed,true);assert.equal(s.node('usbScan').open,false);
 assert.equal(s.manager.source,s.source);
});
test('the Home URL also resumes while a Google Drive deep link stays in control',async()=>{
 const options={savedOrigin:'http://10.0.0.2:8765',remoteConnect:async origin=>({kind:'car',baseUrl:origin,close(){}})};
 const home=setup({...options,handoffHash:'#home'});
 const google=setup({...options,handoffHash:'#googleDriveConnection'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(home.manager.source?.kind,'car');
 assert.equal(home.node('stopAutoResume').hidden,true);
 assert.equal(google.manager.source,null);
});
