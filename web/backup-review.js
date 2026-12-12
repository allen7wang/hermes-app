/* Read-only inspection of already validated, in-memory project snapshots. */
"use strict";

const HermesBackupReview = (() => {
  const fields = { title: "标题", content: "正文", note: "笔记", savedAt: "保存时间" };
  const labels = { different: "疑似修订", ambiguous: "同名待辨", left: "仅左侧", right: "仅右侧", time: "仅时间不同", same: "完全相同" };

  // v1 drops message identifiers. Match duplicate copies one for one, then propose
  // revisions only when both remaining sides have a unique, corroborating match.
  function compare(left, right) {
    const a = new Set(left.map((_, i) => i));
    const b = new Set(right.map((_, i) => i));
    const rows = [];
    const identity = item => [item.kind, item.role, item.title];
    const full = item => [...identity(item), item.content, item.note];

    function groups(items, indices, key) {
      const result = new Map();
      for (const i of indices) {
        const value = JSON.stringify(key(items[i]));
        if (!result.has(value)) result.set(value, []);
        result.get(value).push(i);
      }
      return result;
    }

    function pair(i, j, status) {
      a.delete(i);
      b.delete(j);
      rows.push({ left: [left[i]], right: [right[j]], status });
    }

    function identical(key, status) {
      const matches = groups(right, b, key);
      // Consume duplicates in the same source order on both sides.
      for (const candidates of matches.values()) candidates.reverse();
      for (const i of a) {
        const candidates = matches.get(JSON.stringify(key(left[i])));
        if (candidates?.length) pair(i, candidates.pop(), status);
      }
    }
    identical(item => [...full(item), item.savedAt], "same");
    identical(full, "time");

    // Avoid expanding all pairs when many clips share a title and timestamp.
    function findUnique(items, indices) {
      const nameKey = item => [...identity(item), item.savedAt];
      const bodyKey = item => [item.kind, item.role, item.content, item.savedAt];
      const names = groups(items, indices, nameKey);
      const bodies = groups(items, indices, bodyKey);
      return item => {
        const byName = names.get(JSON.stringify(nameKey(item))) || [];
        const byBody = bodies.get(JSON.stringify(bodyKey(item))) || [];
        if (byName.length > 1 || byBody.length > 1) return;
        if (byName.length && byBody.length && byName[0] !== byBody[0]) return;
        return byName[0] ?? byBody[0];
      };
    }
    const findRight = findUnique(right, b);
    const findLeft = findUnique(left, a);
    for (const i of a) {
      const j = findRight(left[i]);
      if (j !== undefined && findLeft(right[j]) === i) pair(i, j, "different");
    }
    const byTitle = groups(right, b, identity);
    for (const [name, indices] of groups(left, a, identity)) {
      const others = byTitle.get(name);
      if (!others) continue;
      rows.push({ left: indices.map(i => left[i]), right: others.map(j => right[j]), status: "ambiguous" });
      for (const i of indices) a.delete(i);
      for (const j of others) b.delete(j);
    }
    for (const i of a) rows.push({ left: [left[i]], right: [], status: "left" });
    for (const j of b) rows.push({ left: [], right: [right[j]], status: "right" });
    const order = Object.keys(labels);
    return rows.sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status));
  }

  // Mark the changed span between equal ends. Work in Unicode code points.
  function span(text, peer) {
    const a = Array.from(text), b = Array.from(peer);
    let start = 0, tail = 0;
    while (start < a.length && a[start] === b[start]) start++;
    while (tail < Math.min(a.length, b.length) - start && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
    return [a.slice(0, start), a.slice(start, a.length - tail), a.slice(a.length - tail)].map(part => part.join(""));
  }

  function close() {
    const reader = document.getElementById("backupReview");
    if (!reader) return;
    reader.close();
    reader.remove();
  }

  function open({ books, targets = books, source = 0, scope, onDownload, compareWith = "" }) {
    if (!books.length) return;
    close();
    const { esc } = window.HermesCore;
    const reader = document.createElement("dialog");
    reader.id = "backupReview";
    reader.className = "sample-dialog backup-review";
    reader.setAttribute("aria-labelledby", "inspectHeading");
    const options = projects => projects.map((p, i) =>
      `<option value="${i}">${esc(p.name)} · ${p.items.length} 份</option>`).join("");
    reader.innerHTML = `<header class="review-heading">
      <div><small>${esc(scope)} · 本地只读</small><h2 id="inspectHeading">材料核对</h2></div>
      <div class="inspect-actions">
        <button class="btn subtle" id="collectionUndo" disabled>撤销选编操作</button>
        <button class="btn primary" id="inspectCollection" aria-controls="collectionPanel">查看选编 · 0</button>
        <button class="btn subtle" id="inspectClose">关闭核对</button>
      </div>
    </header>
    <div class="inspect-tools">
      <div class="inspect-pair">
        <label class="review-field">查看项目<select id="inspectSource">${options(books)}</select></label>
        <label class="review-field">${targets === books ? "对照项目" : "与本页项目对照"}<select id="inspectTarget">
          <option value="">仅浏览原文</option>${options(targets)}</select></label>
      </div>
      <label class="search"><input type="search" id="inspectQuery" autocomplete="off" aria-label="查找标题、正文、角色或笔记" placeholder="查找标题、正文、角色或笔记"></label>
      <div class="inspect-toolbar">
        <select id="inspectKind" aria-label="材料类型"><option value="">全部材料</option><option value="document">手写资料</option><option value="clip">摘录</option></select>
        <select id="inspectStatus" aria-label="对照结果"></select>
        <select id="inspectProgress" aria-label="核对进度"><option value="">全部进度</option><option value="todo">未核对</option><option value="flag">待复查</option><option value="done">已核对</option></select>
        <button class="chip small" id="collectLeft"></button>
        <button class="chip small" id="collectRight"></button>
        <button class="link-btn" id="inspectReset">清除筛选</button>
      </div>
      <p class="review-status" role="status" id="inspectCount"></p>
    </div>
    <div class="inspect-grid">
      <div id="inspectList" aria-label="材料目录"></div>
      <section id="inspectDetail" aria-label="材料全文" tabindex="-1"></section>
    </div>
    <section id="collectionPanel" aria-label="核对选编" hidden></section>
    <footer id="inspectNotice">核对标记和选编仅在本次窗口中有效。关闭后清空。</footer>`;
    const el = id => reader.querySelector("#" + id);
    const from = el("inspectSource"), to = el("inspectTarget");
    const query = el("inspectQuery"), status = el("inspectStatus");
    const kind = el("inspectKind"), progress = el("inspectProgress");
    const list = el("inspectList"), detail = el("inspectDetail");
    const collection = HermesReviewCollection.mount(reader, { books, targets, scope, onDownload });
    const marks = new Map();
    const pageSize = 25;
    let rows, visible, current, page;
    const itemOf = row => row.left[0] || row.right[0];
    const mark = row => marks.get(row.key) || "todo";
    const progressLabel = { todo: "未核对", flag: "待复查", done: "已核对" };

    function setup() {
      const book = books[from.value];
      for (const option of to.options) option.disabled = targets[option.value] === book;
      if (targets[to.value] === book) to.value = "";
      to.disabled = !targets.some(p => p !== book);
      const target = targets[to.value];
      rows = target ? compare(book.items, target.items)
        : book.items.map(item => ({ left: [item], right: [], status: "" }));
      const counts = new Map();
      rows.forEach((row, i) => {
        row.key = [from.value, to.value, i].join("/");
        counts.set(row.status, (counts.get(row.status) || 0) + 1);
      });
      status.hidden = !target;
      status.innerHTML = '<option value="">全部结果</option>' + Object.entries(labels)
        .filter(([key]) => counts.has(key)).map(([key, label]) => `<option value="${key}">${label} ${counts.get(key)}</option>`).join("");
      resetFilters();
    }

    function resetFilters() {
      query.value = kind.value = progress.value = status.value = "";
      filter();
    }

    function filter(keepCurrent = false) {
      const previous = current;
      const index = keepCurrent ? visible.indexOf(current) : 0;
      const needle = query.value.trim().toLowerCase();
      visible = rows.filter(row => {
        if (kind.value && kind.value !== itemOf(row).kind) return false;
        if (progress.value && progress.value !== mark(row)) return false;
        if (status.value && status.value !== row.status) return false;
        return !needle || [...row.left, ...row.right].some(item =>
          [item.title, item.content, item.note, item.role].some(text => text?.toLowerCase().includes(needle)));
      });
      collection.setFiltered(visible, books[from.value], targets[to.value]);
      const position = Math.max(0, Math.min(index, visible.length - 1));
      current = visible[position];
      page = Math.floor(position / pageSize);
      renderList();
      if (!keepCurrent) list.scrollTop = 0;
      if (keepCurrent && current && previous === current) {
        // Keep the original text nodes and the reading position on long material.
        for (const btn of detail.querySelectorAll("[data-mark]")) {
          btn.setAttribute("aria-pressed", String(mark(current) === btn.dataset.mark));
        }
        el("inspectNext").disabled = !hasNext();
      } else {
        renderDetail();
      }
    }

    function renderList() {
      const done = rows.filter(row => mark(row) === "done").length;
      const flags = rows.filter(row => mark(row) === "flag").length;
      el("inspectCount").textContent = `当前筛选 ${visible.length} / ${rows.length} 项 · 总计已核对 ${done} · 待复查 ${flags} · 未核对 ${rows.length - done - flags}`;
      const start = page * pageSize;
      const pages = Math.ceil(visible.length / pageSize);
      list.innerHTML = visible.slice(start, start + pageSize).map((row, i) => {
        const item = itemOf(row);
        return `<button data-inspect-row="${start + i}" aria-current="${row === current}">
          <small>${row.status ? labels[row.status] : item.kind === "clip" ? "摘录" : "手写资料"} · ${progressLabel[mark(row)]}</small>
          <strong class="clamp-2">${esc(item.title)}</strong></button>`;
      }).join("") + (pages > 1 ? `<div class="inspect-pages">
        <button class="link-btn" data-page="-1" ${page ? "" : "disabled"}>上一页</button>
        <span>${page + 1} / ${pages}</span>
        <button class="link-btn" data-page="1" ${page + 1 === pages ? "disabled" : ""}>下一页</button></div>` : "");
      if (!visible.length) list.innerHTML = "<p>没有符合条件的材料。</p>";
    }

    const hasNext = () => visible.some(row => row !== current && mark(row) === "todo");
    // HTML parsing otherwise silently changes CRLF to LF.
    const literal = text => esc(text).replaceAll("\r", "&#13;");

    function material(item, peer, project) {
      function value(key) {
        const text = item[key] || "";
        if (!peer || text === peer[key]) return literal(text);
        const [start, changed, end] = span(text, peer[key] || "");
        return literal(start) + "<mark>" + literal(changed) + "</mark>" + literal(end);
      }
      return `<article class="inspect-material">
        <h4>${value("title")}</h4>
        <small>${item.kind === "clip" ? "摘录 · " + esc(item.role) : "手写资料"} · 保存于 ${new Date(item.savedAt).toISOString().replace("T", " ").replace("Z", " UTC")}</small>
        <div>${collection.button(project, item)}</div>
        <div class="inspect-body">${value("content")}</div>
        ${item.kind === "clip" ? `<div class="clip-note"><strong>笔记</strong><div class="inspect-note">${value("note") || "无笔记"}</div></div>` : ""}
      </article>`;
    }

    let changeIndex;
    function renderDetail() {
      changeIndex = 0;
      if (!current) {
        detail.replaceChildren();
        return;
      }
      const { left, right, status: result } = current;
      const changed = result === "different" || result === "time";
      let summary = labels[result] || "原文";
      if (changed) {
        const keys = Object.keys(fields).filter(key => left[0][key] !== right[0][key]);
        summary += " · " + keys.map(key => fields[key]).join("、") + "不同";
      }
      if (result === "ambiguous") summary += ` · 左侧 ${left.length} 份，右侧 ${right.length} 份，无法确定对应关系`;
      const column = (project, prefix, items, peer) => `<div class="inspect-side"><h3>${prefix}${esc(project.name)}</h3>
        ${items.map(item => material(item, changed ? peer[0] : null, project)).join("") || "<p>此侧未找到对应材料。</p>"}</div>`;
      detail.innerHTML = `<div class="inspect-controls">
        <button class="chip small" data-mark="done" aria-pressed="${mark(current) === "done"}">已核对</button>
        <button class="chip small" data-mark="flag" aria-pressed="${mark(current) === "flag"}">待复查</button>
        ${result === "different" ? '<button class="link-btn" id="inspectChange">定位差异</button>' : ""}
        <button class="link-btn" id="inspectNext" ${hasNext() ? "" : "disabled"}>下一项未核对</button>
        <button class="link-btn" id="inspectBack">返回目录</button>
      </div>
      <p class="inspect-summary">${summary}</p>
      ${result ? '<p class="footnote">按类型、来源、文字和保存时间对照。保存时间不能确定修订先后。</p>' : ""}
      <div class="inspect-columns">
        ${column(books[from.value], result ? "左 · " : "", left, right)}
        ${result ? column(targets[to.value], "右 · ", right, left) : ""}
      </div>`;
      detail.scrollTop = 0;
    }

    function pick(index) {
      current = visible[index];
      page = Math.floor(index / pageSize);
      renderList();
      renderDetail();
      const active = list.querySelector('[aria-current="true"]');
      active.scrollIntoView({ block: "nearest" });
      detail.focus({ preventScroll: true });
      if (reader.scrollHeight > reader.clientHeight) detail.scrollIntoView({ block: "start" });
    }

    from.value = String(source);
    to.value = String(compareWith);
    from.onchange = to.onchange = setup;
    query.oninput = kind.onchange = status.onchange = progress.onchange = () => filter();
    el("inspectReset").onclick = resetFilters;
    el("inspectClose").onclick = close;
    reader.oncancel = event => { event.preventDefault(); if (!collection.cancel()) close(); };
    list.onclick = event => {
      const btn = event.target.closest("button");
      if (!btn) return;
      if (btn.dataset.page) pick((page + Number(btn.dataset.page)) * pageSize);
      else pick(Number(btn.dataset.inspectRow));
    };
    detail.onclick = event => {
      const btn = event.target.closest("button");
      if (!btn || !current) return;
      if (btn.id === "inspectBack") {
        list.querySelector('[aria-current="true"]').focus();
      } else if (btn.id === "inspectChange") {
        const changes = detail.querySelectorAll("mark");
        if (!changes.length) return;
        const next = changes[changeIndex++ % changes.length];
        for (const change of changes) change.classList.toggle("located", change === next);
        next.scrollIntoView({ block: "center" });
      } else if (btn.id === "inspectNext") {
        const index = visible.indexOf(current);
        const next = visible.findIndex((row, i) => i > index && mark(row) === "todo");
        pick(next < 0 ? visible.findIndex(row => mark(row) === "todo") : next);
      } else if (btn.dataset.mark) {
        const value = btn.dataset.mark;
        if (mark(current) === value) marks.delete(current.key);
        else marks.set(current.key, value);
        filter(true);
        const next = detail.querySelector(`[data-mark="${value}"]`) || progress;
        next.focus({ preventScroll: next !== progress });
      }
    };
    setup();
    document.body.append(reader);
    reader.showModal();
  }

  function sample(onDownload) {
    const memo = { kind: "document", title: "走访计划", content: "周五上午\n东区阅览室\n记录标识位置", savedAt: 1796083200000 };
    const clip = { kind: "clip", title: "入口试读", role: "访谈", content: "读者先看到了 <静音区> 图标。", note: "需要复核", savedAt: 1796083260000 };
    const map = { ...memo, title: "纸图图例", content: "虚线代表待核对路线。", savedAt: 1796083320000 };
    open({ scope: "固定合成样本", onDownload, compareWith: 1, books: [
      { name: "走访手记 · 备份", items: [memo, clip, map, { ...memo, title: "座位记录", content: "靠窗有四个座位。", savedAt: 1796083500000 }] },
      { name: "走访手记 · 本页", items: [{ ...memo, content: "周五下午\n东区阅览室\n记录标识位置" },
        { ...clip, note: "已核对纸面标记" }, map, { ...memo, title: "回访问题", content: "纸图是否容易折叠？", savedAt: 1796083600000 }] }
    ] });
  }
  return { open, close, compare, span, sample };
})();

if (typeof module !== "undefined") module.exports = HermesBackupReview;
