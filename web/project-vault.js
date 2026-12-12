/* Explicit local vault independent of remote connection identity. Plaintext and key live only while unlocked. */
"use strict";
const HermesVault=(()=>{
 const SLOTS=['A','B','C'], MAX=4*1024*1024, MAX_BACKUP_BYTES=6*1024*1024, BACKUP_FORMAT='hermes-encrypted-vault-backup', FORMAT='hermes-local-project-vault', VERSION=1;
 const slots=()=>SLOTS.slice();
 const available=()=>typeof indexedDB!=='undefined'&&typeof crypto!=='undefined'&&!!crypto.subtle;
 const encoder=new TextEncoder();
 function slot(value){if(!SLOTS.includes(value))throw Error('无效资料库槽位。');return value;}
 function snapshot(notebook){
  const projects=notebook.projects();
  if(projects.length>20)throw Error('每个加密资料库最多 20 个项目。');
  const payload=JSON.stringify({format:FORMAT,version:VERSION,projects:projects.map(p=>JSON.parse(HermesNotebooks.backup(p.name,notebook.project(p.id).items)))});
  if(encoder.encode(payload).byteLength>MAX)throw Error('资料库正文最大 4 MiB。');
  return payload;
 }
 function restore(text){
  if(typeof text!=='string'||encoder.encode(text).byteLength>MAX)throw Error('资料库容量超限。');
  let data;try{data=JSON.parse(text)}catch{throw Error('无法读取资料库。');}
  if(!data||Object.keys(data).length!==3||data.format!==FORMAT||data.version!==VERSION||!Array.isArray(data.projects)||data.projects.length>20)throw Error('资料库格式无效。');
  const notebook=HermesNotebooks.createTemporary();
  for(const p of data.projects){
    const plain=JSON.stringify(p),parsed=HermesNotebooks.parseBackup(plain);notebook.restoreProject(plain,parsed.project);
  }
  return notebook;
 }
 function bytes(value,length){if(!(value instanceof Uint8Array)||value.byteLength!==length)throw Error('资料库格式无效。');}
 function valid(record){
  if(!record||record.format!==FORMAT||record.version!==VERSION||!Number.isSafeInteger(record.revision)||record.revision<0||
     !SLOTS.includes(record.slot)||!(record.ciphertext instanceof Uint8Array)||record.ciphertext.byteLength<17||record.ciphertext.byteLength>MAX+16)throw Error('资料库格式无效。');
  bytes(record.salt,16);bytes(record.iv,12);return record;
 }
 async function derive(passphrase,salt){
  if(!available())throw Error('资料库需要 HTTPS 或 localhost 和浏览器 IndexedDB。');
  if(typeof passphrase!=='string'||passphrase.length<12||passphrase.length>256||!passphrase.trim())throw Error('请输入 12–256 个字符的独立资料库口令。');
  const secret=encoder.encode(passphrase);
  try{
   const base=await crypto.subtle.importKey('raw',secret,'PBKDF2',false,['deriveKey']);
   return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }finally{secret.fill(0);}
 }
 function aad(s,r){return encoder.encode(FORMAT+':1:'+s+':'+r+':PBKDF2-SHA256:AES256-GCM:600000');}
 async function seal({slot:s,revision,salt,key},text){
  s=slot(s);if(!Number.isSafeInteger(revision)||revision<0)throw Error('资料库版本无效。');
  const data=encoder.encode(text);
  if(data.length>MAX)throw Error('资料库正文最大 4 MiB。');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  try {
   const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128,additionalData:aad(s,revision)},key,data));
   return {format:FORMAT,version:VERSION,slot:s,revision,salt,iv,ciphertext};
  }finally{data.fill(0);}
 }
 async function unseal(record,key){
  valid(record);let bytes;
  try{
   bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,tagLength:128,additionalData:aad(record.slot,record.revision)},key,record.ciphertext));
   return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }catch{throw Error('无法解锁：口令不正确或资料库已损坏。');}finally{bytes?.fill(0);}
 }
 function open(){
  if(!available())return Promise.reject(Error('当前浏览器不支持本机加密资料库。'));
  return new Promise((resolve,reject)=>{
   const request=indexedDB.open('hermes-explicit-local-vault-v1',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('slots',{keyPath:'slot'});
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(Error('无法访问资料库。'));
   request.onblocked=()=>reject(Error('其它页面正在使用旧资料库版本。'));
  });
 }
 async function read(s){
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
   const request=db.transaction('slots','readonly').objectStore('slots').get(slot(s));
   request.onsuccess=()=>resolve(request.result??null);request.onerror=()=>reject(Error('无法读取资料库。'));
  });}finally{db.close();}
 }
 async function summary(){
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
   const request=db.transaction('slots','readonly').objectStore('slots').getAllKeys();
   request.onsuccess=()=>resolve(SLOTS.map(s=>({slot:s,exists:request.result.includes(s)})));
   request.onerror=()=>reject(Error('无法读取资料库槽位。'));
  });}finally{db.close();}
 }
 async function write(record,expected){
  valid(record);const db=await open();
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('slots','readwrite'),store=tx.objectStore('slots'),request=store.get(record.slot);
   let reason='无法保存资料库。';
   request.onsuccess=()=>{
    const prior=request.result;
    // Compare-and-swap: creation requires absent; save requires exact version and stable salt.
    const matches=expected===null?!prior:prior&&prior.revision===expected.revision&&prior.salt instanceof Uint8Array&&prior.salt.length===expected.salt.length&&prior.salt.every((v,i)=>v===expected.salt[i]);
    if(!matches){reason='其它标签页已更改资料库；请保留项目备份，锁定后重新解锁核对。';tx.abort();return;}
    store.put(record);
   };
   tx.oncomplete=resolve;tx.onabort=()=>reject(Error(reason));tx.onerror=()=>{};
  });}finally{db.close();}
 }
 async function create(s,passphrase,notebook){
  s=slot(s);const text=snapshot(notebook),salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(passphrase,salt);
  const access={slot:s,revision:0,salt,key,savedText:text};
  const record=await seal(access,text);await write(record,null);return access;
 }
 async function unlock(s,passphrase){
  const record=await read(s);if(!record)throw Error('该资料库尚未创建。');valid(record);
  const key=await derive(passphrase,record.salt),text=await unseal(record,key);
  const notebook=restore(text);
  return {access:{slot:record.slot,revision:record.revision,salt:record.salt,key,savedText:snapshot(notebook)},notebook};
 }
 function dirty(access,notebook){
  if(!access||!notebook)return false;
  try{return snapshot(notebook)!==access.savedText;}catch{return true;}
 }
 async function save(access,notebook){
  const next={...access,revision:access.revision+1,savedText:snapshot(notebook)};
  await write(await seal(next,next.savedText),access);return next;
 }
 function base64(bytes){
  let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text);
 }
 function unbase64(value,length=null){
  if(typeof value!=='string'||value.length>MAX_BACKUP_BYTES||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('加密资料库备份格式无效。');
  let bytes;try{bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{throw Error('加密资料库备份格式无效。');}
  if((length!==null&&bytes.length!==length)||base64(bytes)!==value)throw Error('加密资料库备份格式无效。');
  return bytes;
 }
 const backupAAD=encoder.encode(BACKUP_FORMAT+':1:PBKDF2-SHA256:AES256-GCM:600000');
 function backupRecord(text){
  if(typeof text!=='string'||encoder.encode(text).byteLength>MAX_BACKUP_BYTES)throw Error('整个资料库加密文件最大 6 MiB。');
  let data;try{data=JSON.parse(text);}catch{throw Error('无法读取加密资料库文件。');}
  if(!data||Object.keys(data).length!==5||data.format!==BACKUP_FORMAT||data.version!==1)throw Error('不支持的加密资料库备份格式。');
  const salt=unbase64(data.salt,16),iv=unbase64(data.iv,12),ciphertext=unbase64(data.ciphertext);
  if(ciphertext.length<17||ciphertext.length>MAX+16)throw Error('加密资料库容量无效。');
  return {salt,iv,ciphertext};
 }
 async function backup(access,notebook,passphrase){
  if(!access||!available())throw Error('请先解锁当前资料库。');
  const text=snapshot(notebook),data=encoder.encode(text),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  try{
   const key=await derive(passphrase,salt),ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128,additionalData:backupAAD},key,data));
   return JSON.stringify({format:BACKUP_FORMAT,version:1,salt:base64(salt),iv:base64(iv),ciphertext:base64(ciphertext)});
  }finally{data.fill(0);}
 }
 async function previewBackup(text,passphrase){
  const enc=backupRecord(text),key=await derive(passphrase,enc.salt);
  let data;
  try{
   data=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:enc.iv,tagLength:128,additionalData:backupAAD},key,enc.ciphertext));
   return restore(new TextDecoder('utf-8',{fatal:true}).decode(data));
  }catch{throw Error('无法解密：口令不正确或备份已损坏。');}finally{data?.fill(0);}
 }
 async function restoreBackup(s,notebook,newPassphrase){
  // create uses one atomic absent-slot CAS: no overwrite even after preview.
  return create(s,newPassphrase,notebook);
 }
 async function checkAccess(access,passphrase){
  const record=await read(access.slot);
  if(!record||record.revision!==access.revision||record.salt.length!==access.salt.length||!record.salt.every((v,i)=>v===access.salt[i]))throw Error('其它标签页已更改资料库；请锁定后重新核对。');
  const key=await derive(passphrase,record.salt);await unseal(record,key);
 }
 async function rotate(access,notebook,oldPassphrase,newPassphrase){
  if(dirty(access,notebook))throw Error('请先保存当前资料库再轮换口令。');
  if(oldPassphrase===newPassphrase)throw Error('新口令必须不同。');
  await checkAccess(access,oldPassphrase);
  const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(newPassphrase,salt);
  const next={...access,revision:access.revision+1,salt,key,savedText:snapshot(notebook)};
  await write(await seal(next,next.savedText),access);return next;
 }
 async function remove(access,notebook,passphrase,confirmation){
  if(confirmation!=='DELETE '+access.slot)throw Error('请输入准确的删除确认文字。');
  if(dirty(access,notebook))throw Error('请先保存或明确放弃未保存修改。');
  await checkAccess(access,passphrase);
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('slots','readwrite'),store=tx.objectStore('slots'),req=store.get(access.slot);let reason='无法删除资料库。';
   req.onsuccess=()=>{
    const prior=req.result;if(!prior||prior.revision!==access.revision||!(prior.salt instanceof Uint8Array)||prior.salt.length!==access.salt.length||!prior.salt.every((v,i)=>v===access.salt[i])){
     reason='其它标签页已更改资料库；删除已取消。';tx.abort();return;
    }store.delete(access.slot);
   };
   tx.oncomplete=resolve;tx.onabort=()=>reject(Error(reason));tx.onerror=()=>{};
  });}finally{db.close();}
 }
 return {available,summary,create,unlock,save,dirty,slots,MAX_BACKUP_BYTES,backup,backupRecord,previewBackup,restoreBackup,rotate,remove};
})();
