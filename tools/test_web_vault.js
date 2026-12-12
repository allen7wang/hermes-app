"use strict";
const action=name=>'[data-act="'+name+'"]',passA='synthetic-vault-alpha-2026',passB='synthetic-vault-beta-2026';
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
async function confirmSave(){
 await click(action('vault-save'));await click('.modal '+action('modal-confirm'));
 await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('已保存'),'vault saved');
}
async function lock(){
 await click(action('vault-lock'));
 await until(()=>!ui.contentDocument.querySelector(action('vault-lock'))&&!!ui.contentDocument.querySelector(action('vault-choose')),'vault locked');
}
async function testVault(){
 const title='仅合成私有标题甲',body='仅合成资料原文 <em>literal</em>';
 await fill('#formURL',gateway);await fill('#formKey','mock-key');await click('form[data-form=connection] [type=submit]');
 await click('a[href="#/notebooks"]');await addDoc(title,'资料一',body);
 await choose('A',passA,true);
 await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 A 已解锁'),'created A');
 await addDoc('合成项目二','资料二','合成第二正文');
 await notebook();await addDoc('合成项目三','资料三','第三项目');
 await notebook();await fetch('/__offline__',{method:'POST'});const before=await proxyCount();
 await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('有未保存修改'),'dirty');
 await click(action('vault-lock'));await until(()=>ui.contentDocument.querySelector('.modal')?.textContent.includes('未保存修改'),'guard');
 await click('.modal '+action('modal-close'));await confirmSave();await lock();
 check(!ui.contentDocument.body.innerText.includes(title),'locked title absent');
 await choose('A','wrong-vault-password');
 await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('无法解锁'),'wrong password');
 check(!ui.contentDocument.body.innerText.includes(title),'wrong pass did not reveal plaintext');
 await fill('#vaultPassword',passA);await click('form[data-form=vault-access] [type=submit]');
 await until(()=>ui.contentDocument.querySelectorAll('.notebook-page .group-row').length===3,'three restored projects');
 const records=await new Promise((resolve,reject)=>{
  const r=ui.contentWindow.indexedDB.open('hermes-explicit-local-vault-v1',1);
  r.onsuccess=()=>{const db=r.result,q=db.transaction('slots','readonly').objectStore('slots').getAll();q.onsuccess=()=>{db.close();resolve(q.result)};q.onerror=reject;};r.onerror=reject;
 });
 check(records.length===1&&records[0].revision===1,'saved encrypted revision');check(!JSON.stringify(records).includes(title)&&!JSON.stringify(records).includes(body)&&!JSON.stringify(records).includes(passA),'no plaintext in vault record');
 // Explicit independent slot and another passphrase.
 await lock();await choose('B',passB,true);await until(()=>ui.contentDocument.querySelector('.vault-panel p')?.textContent.includes('槽位 B 已解锁'),'created B');
 check(!ui.contentDocument.body.innerText.includes(title),'independent B');await addDoc('合成 B 项目','B材料','仅B槽原文');await confirmSave();await lock();
 await choose('A',passB);await until(()=>ui.contentDocument.querySelector('.modal [role=alert]')?.textContent.includes('无法解锁'),'independent key rejected');
 await fill('#vaultPassword',passA);await click('form[data-form=vault-access] [type=submit]');await until(()=>ui.contentDocument.querySelectorAll('.notebook-page .group-row').length===3,'A reopened');
 ui.contentWindow.location.hash='#/search';await fill('#workspaceQuery','仅合成资料原文');
 await until(()=>ui.contentDocument.body.innerText.includes(title),'search decrypted local materials');
 check(!ui.contentDocument.body.innerText.includes('仅B槽原文'),'search current slot only');
 ui.contentWindow.location.hash='#/notebooks';await element('.vault-panel');
 const previous=ui.contentDocument;ui.contentWindow.location.reload();
 await until(()=>ui.contentDocument!==previous&&!!ui.contentDocument.querySelector(action('vault-choose')),'reload locked');
 check(!ui.contentDocument.body.innerText.includes(title),'no plaintext on reload');
 // Two independently unlocked handles in the disposable same-origin database emulate concurrent tabs.
 const Vault=ui.contentWindow.eval('HermesVault');
 const first=await Vault.unlock('A',passA),second=await Vault.unlock('A',passA);
 first.notebook.saveDocument(null,'并发保留','合成','一端先保存');await Vault.save(first.access,first.notebook);
 second.notebook.saveDocument(null,'并发冲突','合成','另一端过期');
 let conflict=false;try{await Vault.save(second.access,second.notebook);}catch(error){conflict=error.message.includes('已更改');}
 check(conflict,'stale save was rejected');
 const latest=await Vault.unlock('A',passA);check(latest.notebook.projects().some(p=>p.name==='并发保留')&&!latest.notebook.projects().some(p=>p.name==='并发冲突'),'CAS preserves committed revision');
 check(await proxyCount()===before,'offline vault did not access remote gateway');
 passed.push('three-project vault encrypted persistence, independent slots and wrong-password denial, dirty warning, offline search, reload lock and CAS conflict');
 return {passed};
}
testVault().catch(error=>({error:error.stack||String(error)})).then(result=>fetch('/__result__',{method:'POST',body:JSON.stringify(result)}));
