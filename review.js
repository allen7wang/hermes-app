/* A fixed, fictional research project. The reader owns only transient display state. */
(() => {
  "use strict";

  const { esc } = window.HermesCore;
  const materials = [
    { id: "brief", title: "研究范围", source: "项目手记", body: "比较安静阅读区与讨论区的指引。\n本轮仅讨论纸面导览图。" },
    { id: "interview", title: "访谈摘录", source: "会话摘录 · 初访", body: "样本读者在东侧入口看到两块指示牌。\n第二块的 <静音区> 标记更容易辨认。" },
    { id: "method", title: "图例约定", source: "设计笔记", body: "实线表示已走访的路线，虚线表示待核对的路线。" }
  ];
  const sessions = [
    { id: "visit", title: "初访归纳", question: "东侧入口的指示牌有哪些歧义？", refs: ["brief", "interview"] },
    { id: "map", title: "导览图审阅", question: "图例如何区分已走访与待核对路线？", refs: ["method"] },
    { id: "next", title: "下轮访谈", question: "下一轮访谈要补哪些证据？", refs: [] }
  ];
  const statuses = { pending: "待核对", failed: "失败", finished: "完成" };
  const kinds = { added: "新增", modified: "修改", removed: "移除" };
  // file lists use null for unrecorded and [] for an explicitly empty manifest.
  const rounds = [
    { id: "labels", title: "核对入口标注", session: "visit", status: "pending", time: "10:40",
      events: [["10:35", "记录两块标识的位置"], ["10:40", "入口名称存在两个写法，快照停在待人工核对处。"]],
      files: [{ path: "调研/入口标注.md", kind: "modified", before: "标牌位于入口。", after: "标牌位于东侧入口，名称待核对。" }] },
    { id: "legend", title: "汇总导览图例", session: "map", status: "finished", time: "10:20",
      events: [["10:08", "收集三条图例说明"], ["10:16", "整理带文字的版本片段"], ["10:20", "合成记录标为完成。"]],
      files: [{ path: "导览/图例.md", kind: "modified", before: "虚线表示路线。", after: "虚线表示待核对路线。" },
        { path: "导览/阅读区.md", kind: "added", before: "", after: "阅读区位于东侧。\n<安静> 为纸图标记。" },
        { path: "草稿/旧索引.md", kind: "removed" }] },
    { id: "scan", title: "核对附图页码", session: "map", status: "failed", time: "09:55",
      events: [["09:50", "发现资料提到附图 B"], ["09:55", "样本中缺少附图 B，页码核对失败。"]], files: null },
    { id: "outline", title: "阅读访谈提纲", session: "next", status: "finished", time: "09:30",
      events: [["09:24", "阅读三个访谈问题"], ["09:30", "样本记录阅读结束，文件清单为空。"]], files: [] }
  ];

  const dialog = document.getElementById("reviewDemo");
  const panel = document.getElementById("reviewPanel");
  let view, session, refs, status, round, kind, query;
  const options = entries => entries.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
  const sessionName = id => sessions.find(item => item.id === id).title;

  function showContext() {
    const selected = refs.get(session.id);
    panel.innerHTML = `<h3>会话引用预览</h3><label class="review-field">样本会话<select id="reviewSession">${options(sessions.map(s => [s.id, s.title]))}</select></label>
      <p>样本问题 · ${esc(session.question)}</p>
      <fieldset class="review-choices"><legend>本次预览包含的材料</legend>${materials.map(m =>
        `<label><input type="checkbox" data-ref="${m.id}" ${selected.has(m.id) ? "checked" : ""}>${esc(m.title)} <small>${esc(m.source)}</small></label>`).join("")}</fieldset>
      <button class="link-btn" id="restoreRefs">恢复样本引用</button>
      <div class="review-status" role="status" id="refCount"></div><div class="review-list" id="refText"></div>`;
    panel.querySelector("#reviewSession").value = session.id;
    showRefs();
  }

  function showRefs() {
    const included = materials.filter(m => refs.get(session.id).has(m.id));
    const length = included.reduce((n, m) => n + Array.from(m.body).length, 0);
    panel.querySelector("#refCount").textContent = `已选 ${included.length} 份 · 正文 ${length} 字符`;
    panel.querySelector("#refText").innerHTML = included.map(m =>
      `<article><small>${esc(m.source)}</small><h4>${esc(m.title)}</h4><p>${esc(m.body)}</p></article>`).join("") || "<p>本次预览为空。</p>";
  }

  function showEvents() {
    const visible = rounds.filter(r => status === "all" || r.status === status);
    const filters = Object.entries({ all: "全部", ...statuses }).map(([key, label]) => {
      const count = rounds.filter(r => key === "all" || r.status === key).length;
      return `<button class="chip small${status === key ? " selected" : ""}" data-status="${key}" aria-pressed="${status === key}">${label} ${count}</button>`;
    }).join("");
    panel.innerHTML = `<h3>事件回顾</h3><div class="review-options" role="group" aria-label="事件状态">${filters}</div>
      <p class="review-status" role="status">样本第 1 天 · ${visible.length} 轮，按最近事件排序</p>
      <div class="review-list">${visible.map(r => `<details><summary><time>${r.time}</time> · ${statuses[r.status]} · ${esc(r.title)}</summary>
        <p>关联会话 · ${esc(sessionName(r.session))}</p><ol>${r.events.map(([t, text]) => `<li><time>${t}</time> · ${esc(text)}</li>`).join("")}</ol>
        <button class="link-btn" data-round-files="${r.id}">查看本轮变更清单</button></details>`).join("")}</div>`;
  }

  function showFiles() {
    panel.innerHTML = `<h3>每轮变更清单</h3><label class="review-field">样本轮次<select id="reviewRound">${options(rounds.map(r => [r.id, r.time + " · " + r.title]))}</select></label>
      <label class="review-field">变更类型<select id="reviewKind">${options(Object.entries({ all: "全部类型", ...kinds }))}</select></label>
      <label class="review-field">筛选路径<input type="search" id="reviewQuery" autocomplete="off" value="${esc(query)}"></label>
      <p class="review-status" role="status" id="manifestSummary"></p><div class="review-list" id="manifestList"></div>`;
    panel.querySelector("#reviewRound").value = round.id;
    panel.querySelector("#reviewKind").value = kind;
    showManifest();
  }

  function showManifest() {
    const files = round.files;
    const matched = (files || []).filter(f => (kind === "all" || f.kind === kind) && f.path.toLowerCase().includes(query.trim().toLowerCase()));
    let summary = "样本未提供此轮清单，变更数量未知。";
    if (files) summary = files.length ? `列出 ${matched.length} / ${files.length} 个路径` : "样本已记录此轮有 0 个变更文件。";
    panel.querySelector("#manifestSummary").textContent = summary;
    panel.querySelector("#manifestList").innerHTML = matched.map(f => {
      const heading = `${kinds[f.kind]} · <code>${esc(f.path)}</code>`;
      if (f.after === undefined) return `<article>${heading}<p>样本仅提供路径。</p></article>`;
      return `<details><summary>${heading}</summary><h4>变更前片段</h4><p>${esc(f.before || "新增文件，无旧正文。")}</p>
        <h4>变更后片段</h4><p>${esc(f.after)}</p></details>`;
    }).join("") || (files?.length ? "<p>没有符合筛选条件的路径。</p>" : "");
  }

  function navigate(next) {
    view = next;
    for (const btn of dialog.querySelectorAll("[data-view]")) {
      if (btn.dataset.view === view) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }
    if (view === "context") showContext();
    if (view === "events") showEvents();
    if (view === "files") showFiles();
  }

  document.addEventListener("click", event => {
    if (!event.target.closest("[data-open-review]") || dialog.open) return;
    session = sessions[0];
    refs = new Map(sessions.map(s => [s.id, new Set(s.refs)]));
    status = kind = "all";
    round = rounds[0];
    query = "";
    navigate("context");
    dialog.showModal();
  });

  dialog.addEventListener("click", event => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.view) navigate(btn.dataset.view);
    if (btn.id === "restoreRefs") {
      refs.set(session.id, new Set(session.refs));
      showContext();
      panel.querySelector("#restoreRefs").focus();
    }
    if (btn.dataset.status) {
      status = btn.dataset.status;
      showEvents();
      panel.querySelector(`[data-status="${status}"]`).focus();
    }
    if (btn.dataset.roundFiles) {
      round = rounds.find(r => r.id === btn.dataset.roundFiles);
      kind = "all";
      query = "";
      navigate("files");
      panel.querySelector("#reviewRound").focus();
    }
  });

  dialog.addEventListener("change", ({ target }) => {
    if (target.dataset.ref) {
      const selected = refs.get(session.id);
      if (target.checked) selected.add(target.dataset.ref);
      else selected.delete(target.dataset.ref);
      showRefs();
    } else if (target.id === "reviewSession") {
      session = sessions.find(s => s.id === target.value);
      showContext();
      panel.querySelector("#reviewSession").focus();
    } else if (target.id === "reviewRound") {
      round = rounds.find(r => r.id === target.value);
      kind = "all";
      query = "";
      showFiles();
      panel.querySelector("#reviewRound").focus();
    } else if (target.id === "reviewKind") {
      kind = target.value;
      showManifest();
    }
  });
  dialog.addEventListener("input", ({ target }) => {
    if (target.id === "reviewQuery") {
      query = target.value;
      showManifest();
    }
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    panel.replaceChildren();
    refs.clear();
    query = "";
  });
})();
