/* Explicit local saves only. Records are scoped to the active connection and contain text snapshots. */
"use strict";

const HermesNotebooks = (() => {
  function database() {
    return new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error("浏览器未开放本机存储。请允许网站存储后重试。"));
        return;
      }
      const open = indexedDB.open("hermes.project-notebooks", 1);
      open.onupgradeneeded = () => {
        const clips = open.result.createObjectStore("clips", { keyPath: "id", autoIncrement: true });
        clips.createIndex("project", ["scope", "project"]);
        clips.createIndex("source", ["scope", "project", "sessionId", "messageId"], { unique: true });
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(new Error("无法打开本机摘录本，请检查浏览器的网站存储权限。"));
    });
  }

  // Resolve writes only after commit. A failed or conflicting edit leaves the prior snapshot intact.
  async function transaction(mode, operation) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("clips", mode);
        let value;
        let failure;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => {
          if (failure) reject(failure);
          else if (tx.error?.name === "ConstraintError") reject(new Error("这条消息已在该项目中。"));
          else reject(new Error("本机存储操作失败，请检查可用空间或网站存储权限。"));
        };
        operation(tx.objectStore("clips"), result => { value = result; }, message => {
          failure = new Error(message);
          tx.abort();
        });
      });
    } finally {
      db.close();
    }
  }

  function projects(scope) {
    return transaction("readonly", (store, done) => {
      const counts = new Map();
      const keys = IDBKeyRange.bound([scope], [scope, []]);
      const cursor = store.index("project").openKeyCursor(keys);
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (!item) { done(Array.from(counts, ([name, count]) => ({ name, count }))); return; }
        const name = item.key[1];
        counts.set(name, (counts.get(name) || 0) + 1);
        item.continue();
      };
    });
  }

  function entries(scope, project) {
    return transaction("readonly", (store, done) => {
      const get = store.index("project").getAll([scope, project]);
      get.onsuccess = () => done(get.result);
    });
  }

  function fields(project, note) {
    const name = project.trim();
    if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error("请输入 1–80 个字符的单行项目名称。");
    }
    if (note.length > 2000) throw new Error("笔记超过 2,000 个字符。");
    return { project: name, note };
  }

  function capture(scope, source, project, note) {
    const values = fields(project, note);
    if (!source.content.trim() || source.content.length > 100000) {
      throw new Error("仅可摘录有正文且不超过 100,000 个字符的消息。");
    }
    return transaction("readwrite", store => {
      store.add({
        scope, ...values, sessionId: source.sessionId, messageId: source.messageId,
        title: source.title, role: source.role, content: source.content,
        savedAt: Date.now(), revision: 1
      });
    });
  }

  function change(scope, original, values) {
    return transaction("readwrite", (store, done, fail) => {
      const get = store.get(original.id);
      get.onsuccess = () => {
        const record = get.result;
        if (!record || record.scope !== scope || record.revision !== original.revision) {
          fail("这份摘录已变更。请取消后刷新摘录本，核对最新内容。");
          return;
        }
        if (values) store.put({ ...record, ...values, revision: record.revision + 1 });
        else store.delete(record.id);
      };
    });
  }

  function edit(scope, original, project, note) {
    return change(scope, original, fields(project, note));
  }

  // All original text, including Markdown or HTML from the conversation, stays literal.
  function literal(text) {
    let width = 3;
    for (const run of text.matchAll(/`+/g)) width = Math.max(width, run[0].length + 1);
    const fence = "`".repeat(width);
    return [fence + "text", text, fence].join("\n");
  }

  function heading(text) {
    return text.replace(/\s+/g, " ").replace(/[\\`*_{}[\]()<>#!|~&]/g, "\\$&");
  }

  function markdown(project, clips) {
    const parts = ["# " + heading(project)];
    for (const [i, clip] of clips.entries()) {
      parts.push("## " + (i + 1) + ". " + heading(clip.title), "来源角色 · " + heading(clip.role),
        "摘录时间 · " + new Date(clip.savedAt).toISOString(), literal(clip.content));
      if (clip.note) parts.push("### 笔记", literal(clip.note));
    }
    return parts.join("\n\n") + "\n";
  }

  return { projects, entries, capture, edit, remove: (scope, clip) => change(scope, clip, null), markdown };
})();
