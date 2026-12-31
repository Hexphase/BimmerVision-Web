/* Only an opted-in, previously paired tab session can resume on entry. */
document.addEventListener('DOMContentLoaded',()=>{
 const account=window.BVGoogleDriveAccount;
 const manager=window.BVSourceManager,screen=document.getElementById('sourceScreen'),shell=document.querySelector('.app-shell');
 const error=document.getElementById('sourceError'),progress=document.getElementById('sourceProgress'),cancel=document.getElementById('cancelSourceWork'),back=document.getElementById('returnToRecordingsBtn');
 const address=document.getElementById('carAddress'),code=document.getElementById('carCode'),qrFile=document.getElementById('qrFileInput');
 const usbDialog=document.getElementById('usbInstructions'),usbOpen=document.getElementById('openUsbBtn');
 const closeUsb=()=>{if(usbDialog?.open)usbDialog.close();};
 const camera=document.getElementById('qrCameraPanel');let work=null,scanner=null,scanAbort=null,epoch=0;
 let googleBusyButton=null;
 let googleIdleLabel;
 const buttons=['openUsbBtn','connectCarBtn','scanQrBtn','uploadQrBtn','connectGoogleDriveBtn','changeGoogleDriveAccountBtn'].map(id=>document.getElementById(id));
 // This is independent of manual source work. Never steal focus or replace a library.
 const autoChoice=document.getElementById('pairAutoResume');
 const autoSetting=document.getElementById('connectionAutoResume');
 const homeStatus=document.getElementById('homeBmwStatus');
 const stopAuto=document.getElementById('stopAutoResume');
 const onHome=()=>!location.hash||location.hash==='#home';
 let probe=null,retryTimer,delay=3000;
 stopAuto.addEventListener('click',()=>{
  stopResume();
  BVRemoteSource.stopResuming();
  autoChoice.checked=false;
  document.getElementById('homeAllDrives').focus();
 });
 function stopResume(){
  stopAuto.hidden=true;
  if(!probe && !retryTimer)return;
  clearTimeout(retryTimer);retryTimer=null;
  probe?.abort();probe=null;
  if(!manager.source)homeStatus.textContent='Disconnected';
 }
 async function resumeBMW(){
  const origin=BVRemoteSource.savedOrigin?.();
  if(!origin||probe||work||scanner||scanAbort||manager.source||screen.hidden||
     document.hidden||usbDialog.open||!onHome()||document.querySelector('dialog[open]')?.open)return;
  stopAuto.hidden=false;
  const attempt=probe=new AbortController();
  homeStatus.textContent='Looking for your saved BMW…';
  try{
   const car=await BVRemoteSource.connect(origin,{resumeOnly:true,signal:attempt.signal});
   if(attempt!==probe||work||manager.source||document.hidden||screen.hidden||
      !onHome()||usbDialog.open||origin!==BVRemoteSource.savedOrigin()){
    car.close();if(attempt===probe)stopResume();return;
   }
   probe=null;
   manager.setSource(car);
   back.hidden=false;
  }catch{
   if(attempt!==probe)return;
   if(!BVRemoteSource.savedOrigin()){
    stopResume();
    homeStatus.textContent='Session expired. Connect again.';
    return;
   }
   homeStatus.textContent='Waiting for BMW Wi-Fi';
   clearTimeout(retryTimer);
   retryTimer=setTimeout(resumeBMW,delay);
   delay=Math.min(delay*2,60000);
  }finally{if(probe===attempt)probe=null;}
 }
 function onReturn(){
  stopResume();
  if(!document.hidden){delay=3000;resumeBMW();}
 }
 autoSetting.addEventListener('change',()=>{
  if(manager.source?.kind==='car'){
   autoChoice.checked=autoSetting.checked;
   manager.source.setAutoResume?.(autoChoice.checked);
  }
 });
 function message(text){progress.textContent=text||'';}
 function failure(reason){error.textContent=reason?.message||String(reason);error.hidden=false;}
 function stopScanner(){scanAbort?.abort();scanAbort=null;scanner?.();scanner=null;camera.hidden=true;}
 function clearGoogleBusy(){if(googleBusyButton){googleBusyButton.setAttribute?.('aria-busy','false');googleBusyButton.textContent=googleIdleLabel;googleBusyButton=null;}}
 function googleBusy(button,text){if(!googleBusyButton)googleIdleLabel=button.textContent||'Connect Google Drive';googleBusyButton=button;button.textContent=text;button.setAttribute?.('aria-busy','true');driveStatus.textContent=text;}
 let scanTimer;
 const scanPanel=document.getElementById('usbScan'), scanCount=document.getElementById('usbScanCount');
 const bar=document.getElementById('scanProgress'),percentage=document.getElementById('scanPercent');
 let scanningDrive=false;
 function showProgress(completed,total){
  if(!Number.isFinite(completed)||!(total>0)){
   bar.removeAttribute?.('value');percentage.textContent='';return;
  }
  const value=Math.max(0,Math.min(100,Math.floor(100*completed/total)));
  bar.value=value;percentage.textContent=value+'%';
 }
 function openScan(drive,detail){
  scanningDrive=drive;
  document.getElementById('usbScanTitle').textContent=drive?'Opening Google Drive':'Opening USB recordings';
  document.getElementById('scanHelp').textContent=drive?'Checking your recording folders.':'Keep your drive connected.';
  scanCount.textContent=detail;showProgress();
  scanPanel.showModal();
 }
 function closeScan(){clearTimeout(scanTimer);if(scanPanel.open)scanPanel.close();}
 function stopWork(){stopResume();closeScan();clearGoogleBusy();epoch++;work?.abort();work=null;stopScanner();buttons.forEach(b=>b.disabled=false);cancel.hidden=true;message('');}
 function startWork(text){stopWork();work=new AbortController();buttons.forEach(b=>b.disabled=true);error.hidden=true;cancel.hidden=false;message(text);return {token:epoch,signal:work.signal};}
 function show(){closeUsb();stopWork();window.player?.pause();shell.hidden=true;shell.inert=true;screen.hidden=false;back.hidden=!manager.source;document.getElementById('openUsbBtn').focus();}
 function hide(){closeUsb();stopWork();screen.hidden=true;shell.hidden=false;shell.inert=false;const button=document.getElementById('changeSourceBtn'),menu=button.closest?.('details');(button.hidden?document.getElementById('recordingsPageTitle'):menu&&!menu.open?menu.querySelector('summary'):button).focus();}
 function updateSourceAccess(source){
  document.body.dataset.usbSource=String(source.kind==='usb');
  document.body.dataset.sourceReadonly=String(source.readOnly===true);
  document.body.dataset.sourceCanDelete=String(source.kind==='car'&&source.canDelete!==false);
  const notice=document.getElementById('sourceAccessNotice');notice.hidden=source.kind!=='usb';
  if(source.kind==='usb')notice.textContent=source.canLock?'USB lock changes are saved to the drive after you allow write access. Video files stay unchanged.':'USB recordings are open for viewing. Choose Lock or Unlock to allow changes to recording metadata.';
 }
 function chosen(source){
  if(source.kind==='usb' && source.recordingCount===0){
   source.close();stopWork();
   failure(source.warnings[0] || 'No complete recordings found. Choose the BimmerVision folder on your USB drive or a recording folder containing manifest.json and capture.bvr.');
   return;
  }
  work=null;manager.setSource(source);updateSourceAccess(source);closeUsb();if(window.BVDashboard?.sourceSelected(source)){back.hidden=false;stopWork();}else hide();source.indexing?.then(()=>{if(manager.source===source)window.dispatchEvent(new Event('bimmervision:library-updated'));}).catch(()=>{});}

 const driveStatus=document.getElementById('googleDriveStatus'),driveConnect=document.getElementById('connectGoogleDriveBtn'),driveDisconnect=document.getElementById('disconnectGoogleDriveBtn'),driveChange=document.getElementById('changeGoogleDriveAccountBtn');
 function clearDriveSource(){
  if(manager.source?.kind!=='drive')return;
  manager.setSource({kind:'disconnected',readOnly:true,name:'Disconnected',fetch:async()=>new Response(JSON.stringify({recordings:[]}),{headers:{'Content-Type':'application/json'}})});
  back.hidden=true;
 }
 async function connectDrive(event){
  if(work)return;
  const button=event?.currentTarget||driveConnect,accountOnly=window.BVDashboard?.googleAccountOnly===true;
  const reusable=!accountOnly&&button===driveConnect?account.client:null;
  const initial=reusable?'Reading your Google Drive…':'Opening Google sign-in…';
  const job=startWork(initial);googleBusy(button,initial);
  let client=reusable;
  try{
   if(!client)client=await BVGoogleDriveClient.connect({clientId:window.BV_GOOGLE_DRIVE_CONFIG?.clientId,signal:job.signal,prompt:'select_account'});
   if(job.token!==epoch){if(!reusable)client.close();return;}
   const reading=accountOnly?'Checking your Google account…':'Reading your Google Drive…';
   googleBusy(button,reading);message(reading);
   if(accountOnly){
    const about=await client.about({signal:job.signal});
    if(job.token!==epoch){client.close();return;}
    clearDriveSource();
    stopWork();
    account.set(client,about.user);
    return;
   }
   openScan(true,'Finding recordings…');
   const source=await BVGoogleDriveSource.fromClient(client,{signal:job.signal,closeClient:false,
    onProgress:({completed,total,message})=>{
     if(job.token!==epoch)return;
     scanCount.textContent=message;
     showProgress(completed,total);
    }});
   if(job.token!==epoch){source.close();if(!reusable)client.close();return;}
   if(!reusable)account.set(client,source.account);
   chosen(source);
  }catch(e){if(!reusable)client?.close();if(job.token===epoch){stopWork();driveStatus.textContent=e.name==='AbortError'?'Google connection cancelled. You can try again.':'Google Drive connection did not finish. Please try again.';if(e.name!=='AbortError')failure(e);}}
 }
 driveConnect.addEventListener('click',connectDrive);driveChange.addEventListener('click',connectDrive);
 driveDisconnect.addEventListener('click',()=>{
  stopWork();account.clear();clearDriveSource();
  if(!window.BVDashboard)show();
  back.hidden=true;driveStatus.textContent='Disconnected. Your Google Drive session has been removed from this page.';driveDisconnect.hidden=true;driveChange.hidden=true;
 });
 document.getElementById('changeSourceBtn').addEventListener('click',show);back.addEventListener('click',hide);
 function cancelWork(){
  const signingIn=!!googleBusyButton;
  stopWork();
  if(signingIn)driveStatus.textContent='Google connection cancelled. You can try again.';
 }
 cancel.addEventListener('click',cancelWork);
 const pickerStatus=document.getElementById('usbPickerStatus');
 const fileHint='For one recording, select manifest.json and capture.bvr together in the same folder.';
 const nav=window.navigator;
 const ios=/iPhone|iPad|iPod/.test(nav?.userAgent)||(/Macintosh/.test(nav?.userAgent)&&nav.maxTouchPoints>1);
 const storageHint='iOS may need temporary storage for the selected folder. Keep the drive connected until the scan starts.';
 const rootHint='Select the drive’s root folder to find all recordings.';
 if(ios){
  document.getElementById('usbInstructionsText').textContent='In Files, open the USB drive and tap Open at its root. BimmerVision searches all recording folders inside it.';
 }
 const recovery=document.getElementById('usbRecovery');
 let pending=null,pollTimer;
 function endWait(){
  clearTimeout(pollTimer);
  pending=null;
  pickerStatus.removeAttribute?.('data-waiting');
  recovery.hidden=true;
 }
 function checkSelection(){
  if(!pending)return;
  clearTimeout(pollTimer);
  if(pending.field.files?.length||pending.directory())return pending.accept();
  if(!pending.warned&&Date.now()-pending.started>6000){
   pending.warned=true;
   pickerStatus.textContent=ios
    ? 'Waiting for iOS to finish preparing your selection. Keep the drive connected. If Files stopped responding, use Reset picker and try again.'
    : 'Files hasn’t returned a selection yet. You can wait, reset the picker, or drag a recording folder here from Files.';
  }
  pollTimer=setTimeout(checkSelection,500);
 }
 window.addEventListener('focus',checkSelection);
 function readSelection(files,isFolder){
  endWait();
  if(!files.length){pickerStatus.textContent='No files returned. '+fileHint;return;}
  if(!isFolder&&!['manifest.json','capture.bvr'].every(name=>files.some(file=>file.name===name))){
   pickerStatus.textContent='Missing recording files. '+fileHint;
   return;
  }
  return scanFiles(files);
 }
 function bindPicker(field,isFolder){
  let accepted=false;
  const current=()=>document.getElementById(field.id)===field;
  function directory(){
   const entries=field.webkitEntries;
   return isFolder&&entries?.length===1&&entries[0].isDirectory?entries[0]:null;
  }
  function accept(){
   if(accepted||!current()||(pending&&pending.field!==field))return;
   accepted=true;
   if(!field.files.length&&directory()){
    endWait();
    return scanFiles([],directory());
   }
   return readSelection(Array.from(field.files),isFolder);
  }
  field.addEventListener('click',()=>{
   endWait();
   accepted=false;
   field.value='';
   pending={field,accept,directory,started:Date.now()};
   pickerStatus.textContent='Waiting for Files to return your selection…';
   pickerStatus.setAttribute?.('data-waiting','');
   recovery.hidden=false;
   pollTimer=setTimeout(checkSelection,500);
  });
  field.addEventListener('cancel',()=>{
   if(!current()||accepted||(pending&&pending.field!==field))return;
   if(field.files.length||directory())return accept();
   endWait();
   pickerStatus.textContent='Selection cancelled. You can select the root folder again.';
  });
  field.addEventListener('input',()=>{if(field.files.length||directory())return accept();});
  field.addEventListener('change',()=>{
   if(pending?.field===field&&!field.files.length&&!directory()){
    pickerStatus.textContent='Files returned no recordings. Wait for the drive, reset the picker or drag the folder here.';
    pending.warned=true;
    return;
   }
   return accept();
  });
 }
 function resetPickers(){
  endWait();
  for(const id of ['usbFolderInput','usbFilesInput']){
   const field=document.getElementById(id);
   const next=field.cloneNode(false);
   field.replaceWith(next);
   bindPicker(next,id==='usbFolderInput');
  }
 }
 bindPicker(document.getElementById('usbFolderInput'),true);
 bindPicker(document.getElementById('usbFilesInput'),false);
 // Keep this synchronous so the native picker uses the original user gesture.
 // A stalled input must never own the next request or submit its result later.
 document.getElementById('usbFolderChoice').addEventListener('click',()=>{
  resetPickers();
  document.getElementById('usbFolderInput').click();
 });
 document.getElementById('usbReset').addEventListener('click',()=>{
  resetPickers();
  pickerStatus.textContent='Picker reset. '+rootHint;
 });
 usbDialog.addEventListener('close',resetPickers);
 usbDialog.addEventListener('dragover',event=>event.preventDefault());
 usbDialog.addEventListener('drop',event=>{
  event.preventDefault();
  const data=event.dataTransfer;
  const folders=Array.from(data.items||[],item=>item.webkitGetAsEntry?.()).filter(entry=>entry?.isDirectory);
  resetPickers();
  if(folders.length>1){pickerStatus.textContent='Drop one BimmerVision folder at a time.';return;}
  if(folders.length)return scanFiles([],folders[0]);
  return readSelection(Array.from(data.files),false);
 });
 function cancelScan(){
  if(scanningDrive){cancelWork();driveConnect.focus();}
  else{stopWork();usbOpen.focus();}
 }
 scanPanel.addEventListener('cancel',event=>{event.preventDefault();cancelScan();});
 document.getElementById('cancelUsbScan').addEventListener('click',cancelScan);
 usbOpen.addEventListener('click',()=>{
  stopResume();
  document.getElementById('resumeUsb').hidden=manager.source?.kind!=='usb';
  pickerStatus.textContent=ios?storageHint:rootHint;
  usbDialog.showModal();
 });
 document.getElementById('closeUsbInstructionsBtn').addEventListener('click',closeUsb);
 usbDialog.addEventListener('click',event=>{const r=usbDialog.getBoundingClientRect();if(event.target===usbDialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))closeUsb();});
 async function scanFiles(files,directory){
  closeUsb();
  const job=startWork('Opening USB recordings…');
  scanCount.textContent=directory?'Looking for recordings…':'Checking '+files.length.toLocaleString()+' files…';
  function watchDrive(){
   clearTimeout(scanTimer);
   scanTimer=setTimeout(()=>{
    if(job.token===epoch)retry('The drive stopped responding.');
   },60000);
  }
  const onProgress=({phase,completed,total,found})=>{
   if(job.token!==epoch||phase==='route')return;
   watchDrive();
   showProgress(completed,total);
   scanCount.textContent=total==null?'Looking for recordings…':phase==='catalog'
    ? 'Checked '+completed+' of '+total+' folders · '+found+' found'
    : 'Checked '+completed+' of '+total+' files';
  };
  function retry(reason){
   stopWork();
   pickerStatus.textContent=reason.replace(/\.?$/,'.')+' Check the drive connection and select the root folder again.';
   if(!usbDialog.open)usbDialog.showModal();
  }
  try{
   openScan(false,scanCount.textContent);
   watchDrive();
   const options={signal:job.signal,onProgress};
   const source=await (directory?BVLocalSource.fromDroppedFolder(directory,options):BVLocalSource.fromFiles(files,options));
   if(job.token!==epoch){source.close();return;}
   if(source.recordingCount===0){
    source.close();
    retry(source.warnings[0]?.replace(/^[^:]+: /,'')||'No complete recordings found.');
    return;
   }
   closeScan();
   chosen(source);
  }catch(e){if(job.token===epoch)retry(e.message||'Unable to read this drive.');}
 }
 function fillQr(value){const parsed=BVRemoteSource.parseInput(value);address.value=parsed.baseUrl;if(parsed.code)code.value=parsed.code;return parsed;}
 address.addEventListener('change',()=>{try{const p=BVRemoteSource.parseInput(address.value);if(p.code)code.value=p.code;}catch(_){}});
 async function connect({fragmentHandoff=false}={}){
  const job=startWork('Connecting directly to your car…');
  try{
   const parsed=BVRemoteSource.parseInput(address.value);const pairingCode=code.value.trim()||parsed.code;
   const fallback=document.getElementById('carFallbackLink');fallback.href=parsed.baseUrl+'/'+(fragmentHandoff?'':'?'+new URLSearchParams(pairingCode?{code:pairingCode}:{}));document.getElementById('carFallback').hidden=false;
   const source=await BVRemoteSource.connect(address.value,{code:pairingCode,signal:job.signal,onProgress:text=>{if(job.token===epoch)message(text);}});if(job.token!==epoch){source.close();return;}
   if(!fragmentHandoff&&!source.backupClipIds)source.setAutoResume?.(autoChoice.checked);
   code.value='';address.value=parsed.baseUrl;
   chosen(source);
  }catch(e){if(job.token===epoch&&e.name!=='AbortError'){stopWork();failure(e);}}
 }
 document.getElementById('carConnectForm').addEventListener('submit',e=>{e.preventDefault();connect();});
 document.getElementById('uploadQrBtn').addEventListener('click',()=>{qrFile.value='';qrFile.click();});
 qrFile.addEventListener('change',async()=>{
  if(!qrFile.files.length)return;const job=startWork('Reading QR code on your device…');
  try{const value=await BVQRScanner.decodeFile(qrFile.files[0]);if(job.token!==epoch)return;fillQr(value);stopWork();connect();}catch(e){if(job.token===epoch){stopWork();failure(e);}}
 });
 document.getElementById('scanQrBtn').addEventListener('click',async()=>{
  stopWork();error.hidden=true;camera.hidden=false;scanAbort=new AbortController();const cameraEpoch=epoch;
  try{const stop=await BVQRScanner.start(document.getElementById('qrCameraVideo'),{signal:scanAbort.signal,onResult:value=>{if(cameraEpoch!==epoch)return;try{fillQr(value);stopScanner();connect();}catch(e){stopScanner();failure(e);}},onError:e=>{if(cameraEpoch!==epoch)return;stopScanner();failure(e);}});if(cameraEpoch!==epoch){stop();return;}scanner=stop;}
  catch(e){if(cameraEpoch!==epoch)return;stopScanner();if(e.name!=='AbortError')failure(e);}
 });
 document.getElementById('stopQrBtn').addEventListener('click',stopScanner);
 window.addEventListener('pagehide',event=>{stopWork();if(!event.persisted){manager.source?.close();account.clear();}});
 function updateDriveStatus(){driveDisconnect.hidden=!account.client;driveChange.hidden=!account.client;driveStatus.textContent=account.client?'Connected · '+(account.user?.emailAddress||account.user?.displayName||'Google Drive'):'Google Drive is disconnected.';}
 account.subscribe(updateDriveStatus);manager.subscribe(source=>{stopResume();updateSourceAccess(source);
  if(source.kind==='car')autoSetting.checked=!!source.baseUrl&&source.baseUrl===BVRemoteSource.savedOrigin?.();
  if(source.kind!=='car')document.getElementById('phoneBackupInstructions').hidden=true;updateDriveStatus();});
 autoChoice.checked=!!BVRemoteSource.savedOrigin?.();
 let handoff;try{handoff=BVCarHandoff.consume(location,history);}catch(e){failure(e);return;}
 if(handoff){address.value=handoff.address;code.value=handoff.code;connect({fragmentHandoff:true}).then(async()=>{
   code.value='';if(manager.source?.kind!=='car')return;
   const instructions=document.getElementById('phoneBackupInstructions');instructions.hidden=false;instructions.textContent='Phone backup is ready. Choose a recording or entire drive, connect the same Google account as the car, and confirm phone internet use.';
   if(handoff.queue){const ids=manager.source.backupClipIds||[];if(ids.length)await window.BVGoogleDriveBackupUI?.openDrive(ids,"Selected recordings");else await window.BVRemoteBackupPage?.open();}
   if(handoff.clipId)window.BVGoogleDriveBackupUI?.open(handoff.clipId);
   if(handoff.driveClipId){
    const selectedSource=manager.source;
    try{
     const response=await selectedSource.fetch('/api/v1/recordings');if(!response.ok)throw Error('Could not read the selected drive.');const library=await response.json();if(manager.source!==selectedSource)return;
     const drive=DriveGrouper.group((library.recordings||[]).filter(clip=>clip.complete===true)).find(drive=>drive.segments.some(segment=>segment.clip.id.toLowerCase()===handoff.driveClipId));
     if(!drive)throw Error('This drive is no longer available. Select it again from Drive Overview.');
     window.BVGoogleDriveBackupUI.openDrive(drive.segments.map(segment=>segment.clip.id),drive.title);
    }catch(error){instructions.textContent=error.message;}
   }
  });return;}
 const params=new URLSearchParams(location.search);const supplied=params.get('car')||params.get('address');
 if(supplied){document.getElementById('manualPairing').open=true;try{fillQr(supplied);if(params.get('code'))code.value=params.get('code');}catch(e){failure(e);}history.replaceState({},'',location.pathname+location.hash);return;}
 window.addEventListener('visibilitychange',onReturn);
 window.addEventListener('online',onReturn);
 window.addEventListener('pageshow',event=>{if(event.persisted)onReturn();});
 resumeBMW();
});
