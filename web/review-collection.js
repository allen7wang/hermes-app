/* Assemble a new document from individual occurrences within one review window. */
"use strict";

const HermesReviewCollection = (() => {
  const { markdownLiteral, markdownHeading, esc } = typeof module === "object" && module.exports
    ? require("./core.js") : window.HermesCore;

  function createCollection() {
    let selected = [], previous = null;
    const checkpoint = () => { previous = selected.slice(); };
    function undo() {
      if (previous) { selected = previous; previous = null; }
    }
    function addBatch(entries) {
      const seen = new Set(selected.map(e => e.key));
      const added = [];
      for (const entry of entries) {
        if (seen.has(entry.key)) continue;
        seen.add(entry.key);
        added.push(entry);
      }
      if (!added.length) return;
      checkpoint();
      selected = selected.concat(added);
    }
    function duplicates() {
      const seen = new Map(), repeated = new Map();
      for (const [i, {item, key}] of selected.entries()) {
        const signature = JSON.stringify([item.kind, item.title, item.role, item.content, item.note]);
        if (seen.has(signature)) repeated.set(key, seen.get(signature));
        else seen.set(signature, i + 1);
      }
      return repeated;
    }
    function deduplicate() {
      const repeated = duplicates();
      if (!repeated.size) return;
      checkpoint();
      selected = selected.filter(entry => !repeated.has(entry.key));
    }
    const index = key => selected.findIndex(entry => entry.key === key);
    const has = key => index(key) !== -1;
    function remove(key) {
      const i = index(key);
      if (i !== -1) { checkpoint(); selected.splice(i, 1); }
    }
    function toggle(entry) {
      if (has(entry.key)) remove(entry.key);
      else addBatch([entry]);
    }
    function move(key, delta) {
      const i = index(key), next = i + delta;
      if (i < 0 || Math.abs(delta) !== 1 || next < 0 || next >= selected.length) return;
      checkpoint();
      [selected[i], selected[next]] = [selected[next], selected[i]];
    }
    function markdown({ includeNotes = false } = {}) {
      if (!selected.length) return "";
      const parts = ["# 核对选编"];
      selected.forEach(({ project, side, item }, i) => {
        const kind = item.kind === "clip" ? "摘录 · " + markdownHeading(item.role) : "手写资料";
        parts.push("## " + (i + 1) + ". " + markdownHeading(item.title),
          "出处 · " + markdownHeading(project) + " · " + markdownHeading(side),
          kind + " · 保存于 " + new Date(item.savedAt).toISOString(), markdownLiteral(item.content));
        if (includeNotes && item.kind === "clip" && item.note) parts.push("### 笔记", markdownLiteral(item.note));
      });
      return parts.join("\n\n") + "\n";
    }
    return { items: () => selected.slice(), has, remove, toggle, move, markdown, addBatch,
      duplicates, deduplicate, undo, canUndo: () => previous !== null, clear: () => { selected = []; previous = null; } };
  }

  function mount(reader, { books, targets, scope, onDownload }) {
    const get = id => reader.querySelector("#" + id);
    const collection = createCollection();
    const entries = new Map();
    // Use a project's original position, never a filtered row index or a title.
    // Reversing an existing comparison thus keeps selections on their source.
    const projects = targets === books ? books : books.concat(targets);
    const sources = new Map(projects.map((project, i) => {
      const origin = i < books.length ? scope : "本页项目";
      const positions = new Map();
      project.items.forEach((item, n) => {
        const key = i + "-" + n;
        entries.set(key, { key, project: project.name, side: origin + " · 第 " + (n + 1) + " 份", item });
        positions.set(item, key);
      });
      return [project, positions];
    }));

    const toggle = get("inspectCollection");
    const panel = get("collectionPanel");
    const heading = get("inspectHeading");
    const note = get("inspectNotice");
    const grid = reader.querySelector(".inspect-grid");
    const tools = reader.querySelector(".inspect-tools");
    const hint = note.textContent;
    const title = heading.textContent;
    let scroll = 0;
    panel.innerHTML = `<div class="collection-bar">
      <span id="collectionCount" role="status"></span>
      <button class="btn subtle" id="collectionDedupe">仅保留首份</button>
      <label><input type="checkbox" id="collectionNotes"> 包含摘录笔记</label>
      <button class="btn primary" id="collectionDownload">下载明文 Markdown</button>
    </div>
    <p class="footnote">重复项按类型、标题、角色、正文及笔记匹配，忽略时间。只导出下方预览中的文字。文件未经加密，请妥善保管。选编不会合并项目或改变恢复范围。</p>
    <div class="collection-columns">
      <div id="collectionList" aria-label="调整材料顺序"></div>
      <section class="collection-output" aria-label="Markdown 预览">
        <h3>文稿预览</h3><pre id="collectionPreview" tabindex="0"></pre>
      </section>
    </div>`;
    const list = get("collectionList"), preview = get("collectionPreview");
    const include = get("collectionNotes"), download = get("collectionDownload");

    const undo = get("collectionUndo");
    let batches = [];
    function refresh() {
      undo.disabled = !collection.canUndo();
      for (const [button, batch, prefix] of batches) {
        const remaining = batch.filter(e => !collection.has(e.key));
        button.textContent = prefix + " · " + remaining.length;
        button.disabled = !remaining.length;
        button.onclick = () => { collection.addBatch(batch); refresh(); };
      }
      const count = collection.items().length;
      toggle.textContent = panel.hidden ? "查看选编 · " + count : "返回核对";
      toggle.disabled = panel.hidden && count === 0;
      for (const btn of grid.querySelectorAll("[data-collect]")) {
        const selected = collection.has(btn.dataset.collect);
        btn.setAttribute("aria-pressed", String(selected));
        btn.textContent = selected ? "已入选 · 移出" : "加入选编";
      }
    }
    function previewText() {
      preview.textContent = collection.markdown({ includeNotes: include.checked });
      preview.scrollTop = 0;
    }
    function render() {
      const items = collection.items();
      const repeated = collection.duplicates();
      get("collectionDedupe").disabled = repeated.size === 0;
      get("collectionDedupe").textContent = "移出重复副本 · " + repeated.size;
      const notes = items.filter(e => e.item.kind === "clip" && e.item.note).length;
      get("collectionCount").textContent = "已选 " + items.length + " 份材料 · " + notes + " 条可选笔记";
      include.disabled = !notes;
      if (!notes) include.checked = false;
      download.disabled = !items.length;
      list.innerHTML = items.map(({key, project, side, item}, i) => `
        <article class="collection-row" data-entry="${key}">
          <strong>${i + 1}. ${esc(item.title)}</strong>
          <small>${esc(project)} · ${esc(side)}</small>
          ${repeated.has(key) ? `<small>与第 ${repeated.get(key)} 份内容相同</small>` : ""}
          <div role="group" aria-label="第 ${i + 1} 份材料">
            <button data-move="-1" ${i ? "" : "disabled"}>上移</button>
            <button data-move="1" ${i + 1 === items.length ? "disabled" : ""}>下移</button>
            <button data-remove>移出</button>
          </div>
        </article>`).join("") || "<p>选编已空。返回核对可重新选取材料。</p>";
      previewText();
      refresh();
    }
    function back() {
      panel.hidden = true;
      grid.hidden = tools.hidden = false;
      heading.textContent = title;
      note.textContent = hint;
      include.checked = false;
      list.replaceChildren();
      preview.replaceChildren();
      refresh();
      reader.scrollTop = scroll;
      if (toggle.disabled) get("inspectQuery").focus({ preventScroll: true });
      else toggle.focus({ preventScroll: true });
    }
    toggle.onclick = () => {
      if (!panel.hidden) return back();
      scroll = reader.scrollTop;
      grid.hidden = tools.hidden = true;
      panel.hidden = false;
      heading.textContent = "核对选编";
      note.textContent = "关闭核对将清空选编。已下载的文件会保留在设备上。";
      reader.scrollTop = 0;
      render();
    };
    grid.addEventListener("click", event => {
      const btn = event.target.closest("[data-collect]");
      if (!btn) return;
      collection.toggle(entries.get(btn.dataset.collect));
      refresh();
    });
    list.onclick = event => {
      const btn = event.target.closest("button");
      if (!btn) return;
      const row = btn.closest("[data-entry]");
      const key = row.dataset.entry;
      const position = [...list.children].indexOf(row);
      if (btn.hasAttribute("data-remove")) collection.remove(key);
      else collection.move(key, Number(btn.dataset.move));
      render();
      const active = list.querySelector('[data-entry="' + key + '"]') || list.children[Math.min(position, list.children.length - 1)];
      const preferred = active?.querySelector('[data-move="' + btn.dataset.move + '"]:enabled');
      (preferred || active?.querySelector("button:enabled") || toggle).focus();
    };
    undo.onclick = () => {
      collection.undo();
      if (panel.hidden) refresh();
      else { include.checked = false; render(); }
    };
    get("collectionDedupe").onclick = () => { collection.deduplicate(); render(); };
    include.onchange = previewText;
    download.onclick = () => {
      if (reader.open && !panel.hidden && preview.textContent) onDownload(preview.textContent, "信使 - 核对选编");
    };
    refresh();
    return {
      setFiltered(rows, left, right) {
        const batch = (project, side) => rows.flatMap(row => row[side].map(item =>
          entries.get(sources.get(project).get(item))));
        batches = [[get("collectLeft"), batch(left, "left"), right ? "加入左侧筛选结果" : "加入筛选结果"]];
        get("collectRight").hidden = !right;
        if (right) batches.push([get("collectRight"), batch(right, "right"), "加入右侧筛选结果"]);
        refresh();
      },
      button(project, item) {
        const key = sources.get(project).get(item);
        const selected = collection.has(key);
        return `<button class="chip small" data-collect="${key}" aria-pressed="${selected}">${selected ? "已入选 · 移出" : "加入选编"}</button>`;
      },
      cancel() {
        if (panel.hidden) return false;
        back();
        return true;
      }
    };
  }
  return { createCollection, mount };
})();

if (typeof module !== "undefined") module.exports = HermesReviewCollection;
