"use strict";
const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs"), vm=require("node:vm");
const {webcrypto}=require("node:crypto");
const path=require("node:path");
const ctx=vm.createContext({window:{HermesCore:require("../web/core.js")},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,atob,btoa});
vm.runInContext(fs.readFileSync(path.join(__dirname,"../web/notebooks.js"),"utf8"),ctx);
const C=vm.runInContext(fs.readFileSync(path.join(__dirname,"../web/project-crypto.js"),"utf8")+"\nHermesProjectCrypto;",ctx);
const text=JSON.stringify({format:"hermes-workspace-project",version:1,project:"合成主题",items:[{kind:"document",title:"测试",content:"literal\n<em>正文</em>",savedAt:1}]});
const password="synthetic-passphrase-012345";
test("local encryption roundtrip, randomized salts, plain text absent",async()=>{
 const a=await C.encrypt(text,password), b=await C.encrypt(text,password);
 assert.notEqual(a,b);assert.doesNotMatch(a,/合成主题|<em>|synthetic-passphrase/);
 assert.equal(await C.decrypt(a,password),text);
 assert.equal(await C.decrypt(b,password),text);
});
test("incorrect passphrase or modified envelope rejected; strict versions, size and params",async()=>{
 const a=await C.encrypt(text,password);
 await assert.rejects(C.decrypt(a,"wrong-passphrase-000"),/无法解密/);
 const raw=JSON.parse(a);const bytes=Buffer.from(raw.ciphertext,"base64");bytes[0]^=1;raw.ciphertext=bytes.toString("base64");
 await assert.rejects(C.decrypt(JSON.stringify(raw),password),/无法解密/);
 for(const extra of [{version:2},{salt:"abc"},{ciphertext:"AAAA"},{iterations:1}])assert.throws(()=>C.envelope(JSON.stringify({...JSON.parse(a),...extra})));
 await assert.rejects(C.encrypt(text,"short"));
 assert.equal(C.envelope(text),null);
});
