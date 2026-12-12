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

  const MAX_BACKUP_BYTES = 2 * 1024 * 1024;

  function parseBackup(text) {
    if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > MAX_BACKUP_BYTES) {
      throw new Error("项目备份最大 2 MiB。");
    }
    let raw;
    try { raw = JSON.parse(text); } catch { throw new Error("无法读取项目 JSON 备份。"); }
    if (!raw || raw.format !== "hermes-workspace-project" || raw.version !== 1 ||
        typeof raw.project !== "string" || !Array.isArray(raw.items) || !raw.items.length || raw.items.length > 200) {
      throw new Error("仅支持信使项目备份 v1（1–200 份材料）。");
    }
    const project = singleLine(raw.project, "项目名称");
    let documents = 0, documentLength = 0;
    const items = raw.items.map(item => {
      if (!item || !["clip", "document"].includes(item.kind) || typeof item.title !== "string" ||
          !item.title.trim() || item.title.length > 1000 || typeof item.content !== "string" ||
          !item.content.trim() || !Number.isSafeInteger(item.savedAt) || item.savedAt < 0 ||
          !Number.isFinite(new Date(item.savedAt).getTime())) throw new Error("项目备份包含无效材料。");
      if (item.kind === "document") {
        const title = singleLine(item.title, "资料标题");
        documents++;
        documentLength += item.content.length;
        if (item.content.length > 20000 || documents > 20 || documentLength > 200000) {
          throw new Error("手写资料超过当前项目容量限制。");
        }
        return { kind: "document", title, content: item.content, savedAt: item.savedAt };
      }
      if (item.content.length > 100000 || typeof item.note !== "string" || item.note.length > 2000 ||
          typeof item.role !== "string" || !item.role.trim() || item.role.length > 500) {
        throw new Error("备份摘录超过容量或缺少来源说明。");
      }
      return { kind: "clip", title: item.title, content: item.content, note: item.note,
        role: item.role, savedAt: item.savedAt };
    });
    return { project, items };
  }

  function backup(project, items) {
    // Exclude local object IDs, upstream session/message IDs, connection settings and API keys.
    // User-authored text is retained verbatim; it may contain sensitive information.
    const text = JSON.stringify({
      format: "hermes-workspace-project", version: 1, project,
      items: items.map(item => ({ kind: item.kind, title: item.title, content: item.content, savedAt: item.savedAt,
        ...(item.kind === "clip" ? {role: item.role, note: item.note} : {}) })),
    }, null, 2);
    parseBackup(text);
    return text;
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

    function restoreDestination(name) {
      let destination;
      try { destination = singleLine(name, "新项目名称"); }
      catch (error) { return { error: error.message }; }
      if (!projectIds.has(destination)) return { destination };
      // Keep the existing UTF-16 length limit and never split a surrogate pair.
      for (let i = 1; ; i++) {
        const suffix = i === 1 ? "（副本）" : "（副本 " + i + "）";
        const prefix = destination.slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/, "");
        const suggestion = prefix + suffix;
        if (!projectIds.has(suggestion)) return {
          error: "本页已有同名项目，无法覆盖。", conflict: projectIds.get(destination), suggestion
        };
      }
    }

    function restoreProject(text, name) {
      const restored = parseBackup(text); // Validate every item before making any change.
      const { destination, error } = restoreDestination(name);
      if (error) throw new Error(error);
      const projectId = bookId(destination);
      for (const [index, item] of restored.items.entries()) {
        const id = ++nextId;
        const source = item.kind === "clip" ? {sessionId: "restored-" + projectId, messageId: String(index), imported: true} : {};
        items.set(id, {...item, ...source, id, project: destination});
      }
      return projectId;
    }

    return { capture, edit, saveDocument, remove, projects, project, restoreDestination, restoreProject, allItems: () => items.values() };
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

  return { createTemporary, markdown, backup, parseBackup, MAX_BACKUP_BYTES };
})();
