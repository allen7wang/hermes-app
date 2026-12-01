/* The API supplies no verified account ID. Each explicit connection gets a new, document-only
 * notebook. Never open the historical address-keyed database or persist an identity surrogate. */
"use strict";

const HermesNotebooks = (() => {
  function fields(project, note) {
    const name = project.trim();
    if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error("请输入 1–80 个字符的单行项目名称。");
    }
    if (note.length > 2000) throw new Error("笔记超过 2,000 个字符。");
    return { project: name, note };
  }

  function createTemporary() {
    const clips = new Map();
    const projectIds = new Map();
    let nextId = 0;

    function projects() {
      const counts = new Map();
      for (const clip of clips.values()) counts.set(clip.project, (counts.get(clip.project) || 0) + 1);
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
      if (!Array.from(clips.values()).some(clip => clip.project === name)) projectIds.delete(name);
    }

    function unique(source, project) {
      for (const clip of clips.values()) {
        if (clip !== source && clip.project === project && clip.sessionId === source.sessionId && clip.messageId === source.messageId) {
          throw new Error("这条消息已在该项目中。");
        }
      }
    }

    function capture(source, project, note) {
      const values = fields(project, note);
      if (!source.content.trim() || source.content.length > 100000) {
        throw new Error("仅可摘录有正文且不超过 100,000 个字符的消息。");
      }
      unique(source, values.project);
      const projectId = bookId(values.project);
      const id = ++nextId;
      clips.set(id, { ...source, ...values, id, savedAt: Date.now() });
      return projectId;
    }

    function checkCurrent(clip) {
      if (!clip || clips.get(clip.id) !== clip) throw new Error("这份摘录已变更，请返回项目重新选择。");
    }

    function edit(clip, project, note) {
      checkCurrent(clip);
      const values = fields(project, note);
      unique(clip, values.project);
      const projectId = bookId(values.project);
      clips.set(clip.id, { ...clip, ...values });
      prune(clip.project);
      return projectId;
    }

    function remove(clip) {
      checkCurrent(clip);
      clips.delete(clip.id);
      prune(clip.project);
    }

    function project(id) {
      for (const [name, token] of projectIds) {
        if (id === token) return { name, clips: Array.from(clips.values()).filter(clip => clip.project === name) };
      }
      return null;
    }

    return { capture, edit, remove, projects, project };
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

  return { createTemporary, markdown };
})();
