"use strict";
const action=name=>'[data-act="'+name+'"]',passA='synthetic-vault-alpha-2026',passB='synthetic-vault-beta-2026',passNew='synthetic-rotated-vault-2026',backupPass='synthetic-portable-backup-2026';
async function notebook(){
 const back=ui.contentDocument.querySelector('.notebook-page a[href="#/notebooks"]');
 if(back){back.click();await until(()=>ui.contentDocument.querySelector('.notebook-page h1')?.textContent==='本机摘录本','return notebook');}
}
async function addDoc(project,title,body){
 await click(action('new-document'));await fill('#clipProject',project);await fill('#documentTitle',title);await fill('#documentBody',body);
 await click('form[data-form=document-editor] [type=submit]');await until(()=>ui.contentDocument.querySelector('.document-card .clip-text')?.textContent===body,'document saved');
}
async function choose(slot,pass,create=false){
 await click(action('vault-choose'));await click(action('vault-select')+'[data-slot="'+slot+'"]');await fill('#vaultPassword',pass);
 if(create)await fill('#vaultPasswordAgain',pass);
 await click('form[data-form=vault-access] [type=submit]');
}
async function lock(){await click(action('vault-lock'));await until(()=>!!ui.contentDocument.querySelector(action('vault-choose')),'locked');}
async function file(text){
 const input=await element('[data-file="vault-backup"]'),frame=ui.contentWindow,data=new frame.DataTransfer();
 data.items.add(new frame.File([text],"synthetic-vault.json",{type:"application/json"}));input.files=data.files;input.dispatchEvent(new frame.Event("change",{bubbles:true}));
 await element('#vaultBackupPassword');
}
async function preview(pass){
 await fill('#vaultBackupPassword',pass);await click(action('vault-preview'));
}
async function restore(slot,pass){
 await fill('#vaultRestoreSlot',slot);await fill('#vaultRestorePassword',pass);await fill('#vaultRestoreAgain',pass);
 await click('form[data-form=vault-restore] [type=submit]');
}
async function testLifecycle(){
 const title='合成整库项目甲',body='合成可携带正文 <em>literal</em>';
 await fill('#formURL',gateway);await fill('#formKey','mock-key');await click('form[data-form=connection] [type=submit]');
 await click('a[href="#/notebooks"]');await addDoc(title,'合成资料',body);
 await addDoc('合成项目乙','资料二','用于离线搜索');await notebook();
 await choose('A',passA,true);await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 A 已解锁'),'created A');
 await fetch('/__offline__',{method:'POST'});const before=await proxyCount();
 let encrypted;
 const url=ui.contentWindow.URL,create=url.createObjectURL.bind(url);
 url.createObjectURL=blob=>{if(blob.type.startsWith('application/json'))blob.text().then(text=>encrypted=text);return create(blob);};
 await click(action('vault-backup'));await fill('#vaultNewPassword',backupPass);await fill('#vaultNewPasswordAgain',backupPass);
 await click('form[data-form=vault-lifecycle] [type=submit]');await until(()=>encrypted,'real encrypted download');
 check(JSON.parse(encrypted).format==='hermes-encrypted-vault-backup','portable format');
 check(!encrypted.includes(title)&&!encrypted.includes(body)&&!encrypted.includes(backupPass)&&!encrypted.includes('mock-key'),'encrypted backup has no exposed material or connection fields');
 await lock();await click(action('vault-restore'));await file(encrypted);await preview('synthetic-wrong-password');await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('无法解密'),'wrong backup password');
 check(!ui.contentDocument.querySelector('#vaultRestoreSlot'),'wrong pass no restore');
 // Modify a ciphertext byte while preserving valid base64 format.
 const bad=JSON.parse(encrypted);bad.ciphertext=(bad.ciphertext[0]==='A'?'B':'A')+bad.ciphertext.slice(1);
 await file(JSON.stringify(bad));await preview(backupPass);await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('无法解密'),'modified backup rejected');
 check(!ui.contentDocument.querySelector(action('inspect-backup')),'damaged file has no reader');
 // Capture the preview timer and invoke its actual cleanup callback without a five-minute wait.
 const frame=ui.contentWindow,timer=frame.setTimeout;
 let expirePreview;
 frame.setTimeout=(fn,ms,...args)=>{
   if(ms===300000) expirePreview=fn;
   return timer.call(frame,fn,ms,...args);
 };
 await file(encrypted);await preview(backupPass);
 await until(()=>ui.contentDocument.querySelector('.modal [role=status]')?.textContent.includes('2 个项目'),'preview verified');
 frame.setTimeout=timer;
 await click(action('inspect-backup'));
 const source=await element('#inspectSource');
 check(source.options.length===2 && (await element('.inspect-body')).textContent===body,'vault review first project');
 source.value='1';source.dispatchEvent(new frame.Event('change',{bubbles:true}));
 check((await element('.inspect-body')).textContent==='用于离线搜索','vault review second project');
 (await element('#inspectQuery')).dispatchEvent(new frame.CompositionEvent('compositionstart',{bubbles:true}));
 await click('[data-collect]');await click('#inspectCollection');
 check((await element('#collectionPreview')).textContent.includes('用于离线搜索'),'whole backup selection');
 expirePreview();
 check(!ui.contentDocument.querySelector('#backupReview') && !ui.contentDocument.body.innerText.includes('用于离线搜索'),'expiry clears reader');
 check(ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('已过期'),'expired preview requires reselect');
 await file(encrypted);await preview(backupPass);
 await click(action('inspect-backup'));await click('#inspectClose');
 check(ui.contentDocument.querySelector('#vaultRestoreSlot option[value=A]').disabled,'occupied A disabled');
 const Vault=ui.contentWindow.eval('HermesVault');
 // Simulate a second tab claiming B between preview and confirmation.
 const tmp=ui.contentWindow.eval('HermesNotebooks.createTemporary()');
 await Vault.create('B',passB,tmp);
 await restore('B',passB);await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('已更改'),'atomic occupied-slot conflict');
 await restore('C',passB);await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 C 已解锁'),'restore to C');
 check(ui.contentDocument.querySelectorAll('.notebook-page .group-row').length===2,'two restored projects');
 // Rotate current slot; old pass and stale CAS no longer authorize it.
 const stale=await Vault.unlock('C',passB);
 await click(action('vault-rotate'));await fill('#vaultCurrentPassword',passB);await fill('#vaultNewPassword',passNew);await fill('#vaultNewPasswordAgain',passNew);
 await click('form[data-form=vault-lifecycle] [type=submit]');await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('版本 1'),'rotated');
 let conflict=false;try{await Vault.save(stale.access,stale.notebook);}catch(e){conflict=e.message.includes('已更改');}check(conflict,'stale key cannot overwrite rotated record');
 await lock();await choose('C',passB);await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('无法解锁'),'old password rejected');
 await fill('#vaultPassword',passNew);await click('form[data-form=vault-access] [type=submit]');await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 C 已解锁'),'new password accepted');
 // Exercise actual idle callback with controlled synthetic time, no long sleep.
 const win=ui.contentWindow,originalNow=win.Date.now;let base=originalNow();
 win.Date.now=()=>base;
 const idle=await element('#vaultIdleMinutes');idle.value='1';idle.dispatchEvent(new win.Event('change',{bubbles:true}));
 await click('.notebook-page .group-row');await click(action('compare-project'));
 await element('#backupReview');
 await click('[data-collect]');await click('#inspectCollection');await element('#collectionPreview');
 base+=61000;win.dispatchEvent(new win.Event('focus'));
 await until(()=>!!ui.contentDocument.querySelector(action('vault-choose')),'idle lock');
 win.Date.now=originalNow;
 check(!ui.contentDocument.querySelector('#backupReview'),'idle lock closed project reader');
 passed.push('multi-project backup reader, preview expiry, independent re-preview and idle-lock cleanup');
 check(!ui.contentDocument.body.innerText.includes(title),'locked UI clear');
 await choose('C',passNew);await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 C 已解锁'),'unlock C again');
 ui.contentWindow.location.hash='#/search';await fill('#workspaceQuery','用于离线搜索');
 await until(()=>ui.contentDocument.body.innerText.includes('合成项目乙'),'offline full search');
 ui.contentWindow.location.hash='#/notebooks';await element('.vault-panel');
 await click(action('vault-delete'));await fill('#vaultCurrentPassword','synthetic-wrong-password');await fill('#vaultDeleteConfirm','DELETE C');
 await click('form[data-form=vault-lifecycle] [type=submit]');await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('无法解锁'),'delete wrong password refused');
 await fill('#vaultCurrentPassword',passNew);await fill('#vaultDeleteConfirm','DELETE A');
 await click('form[data-form=vault-lifecycle] [type=submit]');await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('准确'),'confirmation refused');
 await fill('#vaultCurrentPassword',passNew);await fill('#vaultDeleteConfirm','DELETE C');
 await click('form[data-form=vault-lifecycle] [type=submit]');await until(()=>!!ui.contentDocument.querySelector(action('vault-choose')),'C deleted');
 const slots=await Vault.summary();check(slots.find(s=>s.slot==='A').exists&&slots.find(s=>s.slot==='B').exists&&!slots.find(s=>s.slot==='C').exists,'other slots preserved');
 await choose('A',passA);await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 A 已解锁'),'source unaffected');
 const prev=ui.contentDocument;ui.contentWindow.location.reload();await until(()=>ui.contentDocument!==prev&&!!ui.contentDocument.querySelector(action('vault-choose')),'reload locked');
 check(await proxyCount()===before,'offline lifecycle did not access gateway');
 passed.push('actual encrypted download, bad password and tampered ciphertext rejection, empty-slot preview & CAS conflict, rotation, idle lock, offline search, reauthenticated deletion, independent slots and reload lock');
 return {passed,encrypted};
}
testLifecycle().catch(error=>({error:error.stack||String(error)})).then(result=>fetch('/__result__',{method:'POST',body:JSON.stringify(result)}));
