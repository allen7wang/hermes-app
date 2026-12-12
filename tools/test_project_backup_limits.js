"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const {readFileSync}=require("node:fs");
const {webcrypto}=require("node:crypto");
const Core=require("../web/core.js");
const ctx=vm.createContext({window:{HermesCore:Core},crypto:webcrypto,TextEncoder});
const Lib=vm.runInContext(readFileSync(require("node:path").join(__dirname,"../web/notebooks.js"),"utf8")+"\nHermesNotebooks;",ctx);
const wrap=items=>JSON.stringify({format:"hermes-workspace-project",version:1,project:"示例",items});
const doc=(content="body")=>({kind:"document",title:"Doc",content,savedAt:1});
test("enforces schema and original document / project bounds before mutation",()=>{
  const book=Lib.createTemporary();
  const invalid=["{}",wrap([]),wrap([doc("a".repeat(20001))]),wrap(Array(21).fill(doc())),
    wrap(Array(11).fill(doc("a".repeat(20000)))),wrap([{...doc(),savedAt:9e15}]),
    wrap([{kind:"clip",title:"clip",content:"x",savedAt:1,role:"",note:""}]),
    "x".repeat(Lib.MAX_BACKUP_BYTES+1)];
  for(const text of invalid) {
    assert.throws(()=>book.restoreProject(text,"新项目"));
    assert.equal(book.projects().length,0);
  }
});
test("backup roundtrip retains ordered literal materials and strips remote references",()=>{
  const book=Lib.createTemporary();
  const id=book.saveDocument(null,"项目","文档","\n<em>literal</em>\n");
  book.capture({sessionId:"synthetic-session",messageId:"synthetic-message",title:"合成会话",role:"Hermes",content:"合成答复"},"项目","备注");
  const original=book.project(id);
  const text=Lib.backup(original.name,original.items);
  assert.doesNotMatch(text,/synthetic-session|synthetic-message|"id"|"sessionId"|"key"/);
  const restoredId=book.restoreProject(text,"新项目");
  const restored=book.project(restoredId);
  assert.equal(restored.items[0].content,original.items[0].content);
  assert.equal(restored.items[1].note,original.items[1].note);
  assert.equal(restored.items[1].savedAt,original.items[1].savedAt);
  assert.equal(restored.items[1].imported,true);
  assert.throws(()=>book.restoreProject(text,"项目"));
  assert.equal(book.projects().length,2);
});
test("preflight is read-only, handles multiple collisions and rechecks the destination at write time",()=>{
  const book=Lib.createTemporary(), text=wrap([doc()]);
  const original=book.restoreProject(text,"原项目");
  assert.equal(book.restoreDestination("  原项目 ").conflict,original);
  const copy=book.restoreDestination("原项目").suggestion;
  assert.equal(copy,"原项目（副本）");
  assert.equal(book.restoreDestination(" "+copy+" ").destination,copy);
  assert.equal(book.projects().length,1);
  book.restoreProject(text,copy);
  assert.throws(()=>book.restoreProject(text,copy),/同名/);
  assert.equal(book.restoreDestination("原项目").suggestion,"原项目（副本 2）");
  for(const invalid of ["  ","a\nb","a".repeat(81)]) {
    assert.ok(book.restoreDestination(invalid).error);
    assert.throws(()=>book.restoreProject(text,invalid));
  }
  assert.equal(book.projects().length,2);
});
test("copy names respect the project limit without splitting a surrogate pair",()=>{
  const book=Lib.createTemporary(), text=wrap([doc()]);
  const name="样".repeat(75)+"📒甲乙丙";
  book.restoreProject(text,name);
  const copy=book.restoreDestination(name).suggestion;
  assert.equal(copy,"样".repeat(75)+"（副本）");
  assert.equal(book.project(book.restoreProject(text,copy)).name,copy);
});
