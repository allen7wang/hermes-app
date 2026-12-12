/* Explicit local encrypted backup; no upload or persistent passphrase. */
"use strict";
const HermesProjectCrypto = (() => {
  const MAX_BYTES = 3 * 1024 * 1024;
  const ITERATIONS = 600000;
  const FORMAT = "hermes-workspace-project-encrypted";
  const AAD = new TextEncoder().encode(FORMAT + ":1:PBKDF2-SHA256:AES-256-GCM:600000");
  const keys = ["format","version","salt","iv","ciphertext"];
  const available = () => typeof crypto !== "undefined" && !!crypto.subtle;
  function base64(bytes) {
    let text = "";
    for (let at=0;at<bytes.length;at+=8192) text+=String.fromCharCode(...bytes.subarray(at,at+8192));
    return btoa(text);
  }
  function unbase64(value, size = null) {
    if (typeof value!=="string" || value.length>MAX_BYTES || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw Error("加密备份字段无效。");
    let bytes;
    try { bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0)); } catch { throw Error("加密备份字段无效。"); }
    if ((size!==null&&bytes.length!==size)||base64(bytes)!==value) throw Error("加密备份字段无效。");
    return bytes;
  }
  function envelope(text) {
    if(typeof text!=="string" || new TextEncoder().encode(text).byteLength>MAX_BYTES) throw Error("加密项目备份最大 3 MiB。");
    let raw;
    try { raw=JSON.parse(text); } catch { return null; }
    if(raw?.format!==FORMAT)return null;
    if(raw.version!==1||Object.keys(raw).length!==keys.length||keys.some(k=>!Object.hasOwn(raw,k)))throw Error("不支持的加密项目备份版本。");
    const salt=unbase64(raw.salt,16),iv=unbase64(raw.iv,12),ciphertext=unbase64(raw.ciphertext);
    if(ciphertext.length<17||ciphertext.length>HermesNotebooks.MAX_BACKUP_BYTES+16)throw Error("加密备份容量无效。");
    return {salt,iv,ciphertext};
  }
  async function key(passphrase,salt,usage) {
    if(!available()) throw Error("当前浏览器需要安全来源（HTTPS 或 localhost）才能使用加密备份。");
    if(typeof passphrase!=="string"||passphrase.length<12||passphrase.length>256||!passphrase.trim())throw Error("请输入 12–256 个字符的独立备份口令。");
    const secret = new TextEncoder().encode(passphrase);
    try {
      const input=await crypto.subtle.importKey("raw",secret,"PBKDF2",false,["deriveKey"]);
      return await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:ITERATIONS},input,{name:"AES-GCM",length:256},false,[usage]);
    } finally { secret.fill(0); }
  }
  async function encrypt(text,passphrase) {
    HermesNotebooks.parseBackup(text);
    if(!available())throw Error("当前浏览器需要安全来源才能使用加密备份。");
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const encryptionKey=await key(passphrase,salt,"encrypt");
    const bytes=new TextEncoder().encode(text);
    try {
      const cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:AAD,tagLength:128},encryptionKey,bytes));
      return JSON.stringify({format:FORMAT,version:1,salt:base64(salt),iv:base64(iv),ciphertext:base64(cipher)});
    } finally { bytes.fill(0); }
  }
  async function decrypt(text,passphrase) {
    const enc=envelope(text);
    if(!enc)throw Error("不是受支持的加密项目备份。");
    const decryptionKey=await key(passphrase,enc.salt,"decrypt");
    let bytes;
    try {
      bytes=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:enc.iv,additionalData:AAD,tagLength:128},decryptionKey,enc.ciphertext));
      const result=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      HermesNotebooks.parseBackup(result);
      return result;
    } catch { throw Error("无法解密：备份口令不正确或文件已损坏。"); }
    finally { bytes?.fill(0); }
  }
  return { MAX_BYTES, available, envelope, encrypt, decrypt };
})();
