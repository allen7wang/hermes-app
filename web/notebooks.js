/* The API supplies no verified account ID. Each explicit connection gets a new, document-only
 * notebook. Never open the historical address-keyed database or persist an identity surrogate. */
"use strict";

const HermesNotebooks = (() => {
  function singleLine(value, label) {
    const name = value.trim();
    if (!name || name.length > 80 || /[\x00-\x1f\x7f\u2028\u2029]/.test(name)) {
      throw new Error("请输入 1–80 个字符的单行" + label + "。");
    }
    return name;
  }

  function clipFields(project, note) {
    if (note.length > 2000) throw new Error("笔记超过 2,000 个字符。");
    return { project: singleLine(project, "项目名称"), note };
  }

  function createTemporary() {
    const items = new Map();
    const projectIds = new Map();
    let nextId = 0;

    function projects() {
      const counts = new Map();
      for (const item of items.values()) counts.set(item.project, (counts.get(item.project) || 0) + 1);
      return Array.from(counts, ([name, count]) => ({ name, count, id: projectIds.get(name) }));
    }

    function bookId(name) {
      if (!projectIds.has(name)) {
        // This opaque navigation ID carries no project name and grants no access to another document.
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        projectIds.set(name, Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""));
      }
      return projectIds.get(name);
    }

    function prune(name) {
      if (!Array.from(items.values()).some(item => item.project === name)) projectIds.delete(name);
    }

    function unique(source, project) {
      for (const clip of items.values()) {
        if (clip.kind === "clip" && clip !== source && clip.project === project && clip.sessionId === source.sessionId && clip.messageId === source.messageId) {
          throw new Error("这条消息已在该项目中。");
        }
      }
    }

    function checkCurrent(item) {
      if (!item || items.get(item.id) !== item) throw new Error("这份材料已变更，请返回项目重新选择。");
    }

    function save(existing, values) {
      const projectId = bookId(values.project);
      const id = existing?.id ?? ++nextId;
      items.set(id, { ...values, id, savedAt: existing?.savedAt ?? Date.now() });
      if (existing && existing.project !== values.project) prune(existing.project);
      return projectId;
    }

    function capture(source, project, note) {
      const values = clipFields(project, note);
      if (!source.content.trim() || source.content.length > 100000) {
        throw new Error("仅可摘录有正文且不超过 100,000 个字符的消息。");
      }
      unique(source, values.project);
      return save(null, { ...source, ...values, kind: "clip" });
    }

    function edit(clip, project, note) {
      checkCurrent(clip);
      const values = clipFields(project, note);
      unique(clip, values.project);
      return save(clip, { ...clip, ...values });
    }

    function saveDocument(existing, project, title, content) {
      if (existing) checkCurrent(existing);
      const name = singleLine(project, "项目名称");
      const heading = singleLine(title, "资料标题");
      if (!content.trim() || content.length > 20000) throw new Error("请输入 1–20,000 个字符的资料正文。");
      let count = 1;
      let length = content.length;
      for (const item of items.values()) {
        if (item !== existing && item.project === name && item.kind === "document") {
          count++;
          length += item.content.length;
        }
      }
      if (count > 20 || length > 200000) throw new Error("每个项目最多 20 篇手写资料，正文合计最多 200,000 个字符。");
      return save(existing, { kind: "document", project: name, title: heading, content });
    }

    function remove(item) {
      checkCurrent(item);
      items.delete(item.id);
      prune(item.project);
    }

    function project(id) {
      for (const [name, token] of projectIds) {
        if (id === token) return { name, items: Array.from(items.values()).filter(item => item.project === name) };
      }
      return null;
    }

    return { capture, edit, saveDocument, remove, projects, project, allItems: () => items.values() };
  }

  const { markdownLiteral: literal, markdownHeading: heading } = window.HermesCore;

  function markdown(project, items) {
    const parts = ["# " + heading(project)];
    for (const [i, item] of items.entries()) {
      parts.push("## " + (i + 1) + ". " + heading(item.title));
      if (item.kind === "document") {
        parts.push("手写资料", literal(item.content));
      } else {
        parts.push("来源角色 · " + heading(item.role), "摘录时间 · " + new Date(item.savedAt).toISOString(), literal(item.content));
        if (item.note) parts.push("### 笔记", literal(item.note));
      }
    }
    return parts.join("\n\n") + "\n";
  }

  return { createTemporary, markdown };
})();
