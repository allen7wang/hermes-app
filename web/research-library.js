/* Read-only writing exercises. All source messages and variable choices ship with this page. */
(() => {
  "use strict";
  const { esc } = window.HermesCore;
  const threads = [
    { title: "入口试读", project: "阅读空间", messages: [
      { role: "提问", text: "读者如何识别安静阅读区？" },
      { role: "回答", text: "东侧入口的 <静音区> 图标贴近门框。\n两位样本读者均先看到图标。", note: "区分看到图标与理解含义。" },
      { role: "提问", text: "下轮请分别记录看到和读懂的时点。", note: "可直接用作追问。" }
    ] },
    { title: "借阅流程复核", project: "服务手册", messages: [
      { role: "提问", text: "哪一步需要补充解释？" },
      { role: "回答", text: "测试卡把归还点写作「归还台」，现场样本标为「服务台」。", note: "先统一两个叫法。" }
    ] },
    { title: "早期纸图走访", project: "阅读空间", archived: true, messages: [
      { role: "提问", text: "旧纸图的图例放在哪里？" },
      { role: "回答", text: "旧版纸图把图例排在折页背面。", note: "此观察来自已归档的纸图。" }
    ] }
  ];
  const records = threads.flatMap((thread, t) => thread.messages.map((message, i) =>
    ({ id: t + "-" + i, thread, message, index: i })));
  const templates = [
    { title: "证据简报", pattern: "致【读者】：\n请围绕【主题】整理观察，并注明每条证据的出处。", slots: {
      "读者": ["项目编辑", "体验研究员"], "主题": ["入口标识", "借阅流程"] } },
    { title: "访谈提纲", pattern: "访谈对象：【对象】\n场景：【场景】\n请先了解现状，再追问具体例子。", slots: {
      "对象": ["初次来访者", "常客"], "场景": ["纸图阅读", "柜台借还"] } }
  ];
  const dialog = document.querySelector("#libraryDemo");
  const panel = document.querySelector("#libraryPanel");
  let state;

  function provenance(r) {
    return r.thread.project + " · " + r.thread.title + (r.thread.archived ? "（归档）" : "") + " · 第 " + (r.index + 1) + " 条 · " + r.message.role;
  }

  function sources() {
    panel.innerHTML = `<h3>查找并核对出处</h3>
      <label class="review-field">查找原文、收藏备注或来源<input type="search" id="libraryQuery" autocomplete="off" value="${esc(state.query)}"></label>
      <div class="review-options"><label><input id="onlySaved" type="checkbox" ${state.saved ? "checked" : ""}> 仅收藏</label>
      <label><input id="withArchive" type="checkbox" ${state.archive ? "checked" : ""}> 包含归档</label></div>
      <p class="review-status" id="sourceCount" role="status"></p>
      <div class="review-list" id="sourceList"></div>`;
    sourceRows();
  }

  function sourceRows() {
    const q = state.query.trim().toLowerCase();
    const hits = records.filter(r => (!state.saved || r.message.note) && (state.archive || !r.thread.archived) &&
      [r.message.text, r.message.note || "", provenance(r)].some(value => value.toLowerCase().includes(q)));
    panel.querySelector("#sourceList").innerHTML = hits.map(r => `<article class="library-source">
      <small>${esc(provenance(r))}</small><p>${esc(r.message.text)}</p>
      ${r.message.note ? `<small>收藏备注 · ${esc(r.message.note)}</small>` : ""}
      <details><summary>查看原对话</summary><ol class="library-thread">${r.thread.messages.map((m, i) =>
        `<li ${i === r.index ? 'aria-current="true"' : ""}><strong>${i === r.index ? "命中 · " : ""}${m.role}</strong><p>${esc(m.text)}</p></li>`).join("")}</ol></details>
      <label><input type="checkbox" data-pick="${r.id}" ${state.order.includes(r) ? "checked" : ""}> 加入证据汇编</label>
      </article>`).join("") || "<p>没有匹配的消息，可调整关键词或范围。</p>";
    sourceCount();
  }

  function sourceCount() {
    const visible = new Set([...panel.querySelectorAll("[data-pick]")].map(el => el.dataset.pick));
    const outside = state.order.filter(item => !visible.has(item.id)).length;
    panel.querySelector("#sourceCount").textContent = `找到 ${visible.size} 条 · 已选 ${state.order.length} 条（筛选外 ${outside} 条）`;
  }

  function outline() {
    panel.innerHTML = `<h3>按写作顺序汇编证据</h3>
      <p class="review-status" role="status">已选 ${state.order.length} 条 · 来自 ${new Set(state.order.map(r => r.thread)).size} 段对话</p>
      <div class="review-options"><label><input type="checkbox" id="outlineNotes" ${state.notes ? "checked" : ""}> 展示收藏备注</label>
        <button class="link-btn" data-jump="sources">返回选材</button></div>
      <div class="review-list library-outline">${state.order.map((r, i) => `<article><h4>${i + 1}. ${esc(provenance(r))}</h4>
        <p>${esc(r.message.text)}</p>${state.notes && r.message.note ? `<p>收藏备注 · ${esc(r.message.note)}</p>` : ""}
        <div class="review-options"><button class="link-btn" data-move="up" data-id="${r.id}" ${i ? "" : "disabled"}>上移</button>
        <button class="link-btn" data-move="down" data-id="${r.id}" ${i + 1 < state.order.length ? "" : "disabled"}>下移</button>
        <button class="link-btn" data-move="remove" data-id="${r.id}">移出汇编</button></div></article>`).join("") || "<p>汇编为空。请先从收藏溯源中选材。</p>"}</div>`;
  }

  function templateView() {
    const t = templates[state.template];
    panel.innerHTML = `<h3>模板试填</h3><label class="review-field">样本模板<select id="writingTemplate">
      ${templates.map((t, i) => `<option value="${i}" ${i === state.template ? "selected" : ""}>${t.title}</option>`).join("")}</select></label>
      ${Object.entries(t.slots).map(([slot, values]) => `<label class="review-field">${slot}<select data-slot="${slot}">
        <option value="">待选择</option>${values.map(value => `<option ${value === state.values[slot] ? "selected" : ""}>${esc(value)}</option>`).join("")}</select></label>`).join("")}
      <label><input type="checkbox" id="templateEvidence" ${state.attach ? "checked" : ""}> 附上汇编中的原文与出处（${state.order.length} 条）</label>
      <p class="review-status" id="templateStatus" role="status"></p><article class="card"><h4>试读全文</h4><p class="library-preview"></p></article>`;
    templateText();
  }

  function templateText() {
    const t = templates[state.template];
    const missing = Object.keys(t.slots).filter(slot => !state.values[slot]);
    panel.querySelector("#templateStatus").textContent = missing.length ? "待选变量 · " + missing.join("、") : "所有变量已填入";
    const parts = [t.pattern.replace(/【([^】]+)】/g, (token, slot) => state.values[slot] || token)];
    if (state.attach) {
      parts.push(state.order.length ? "证据原文" : "证据汇编为空");
      for (const r of state.order) parts.push(provenance(r) + "\n" + r.message.text);
    }
    panel.querySelector(".library-preview").textContent = parts.join("\n\n");
  }

  function show(view) {
    for (const btn of dialog.querySelectorAll("[data-library-view]")) {
      if (btn.dataset.libraryView === view) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }
    if (view === "sources") sources();
    if (view === "outline") outline();
    if (view === "templates") templateView();
  }

  document.addEventListener("click", event => {
    if (!event.target.closest("[data-open-library]") || dialog.open) return;
    state = { saved: true, archive: false, query: "", order: [], notes: false, template: 0, values: {}, attach: false };
    show("sources");
    dialog.showModal();
  });
  dialog.addEventListener("input", ({ target }) => {
    if (target.id === "libraryQuery") { state.query = target.value; sourceRows(); }
  });
  dialog.addEventListener("change", ({ target }) => {
    if (target.id === "onlySaved" || target.id === "withArchive") {
      state[target.id === "onlySaved" ? "saved" : "archive"] = target.checked;
      sourceRows();
    } else if (target.dataset.pick) {
      const r = records.find(item => item.id === target.dataset.pick);
      if (target.checked && !state.order.includes(r)) state.order.push(r);
      if (!target.checked) state.order = state.order.filter(item => item !== r);
      // Keep the current row, expanded context and keyboard focus intact.
      sourceCount();
    } else if (target.id === "outlineNotes") {
      state.notes = target.checked; outline(); panel.querySelector("#outlineNotes").focus();
    } else if (target.id === "writingTemplate") {
      state.template = Number(target.value); state.values = {}; templateView(); panel.querySelector("#writingTemplate").focus();
    } else if (target.dataset.slot) {
      state.values[target.dataset.slot] = target.value; templateText();
    } else if (target.id === "templateEvidence") {
      state.attach = target.checked; templateText();
    }
  });
  dialog.addEventListener("click", ({ target }) => {
    const btn = target.closest("button");
    if (!btn) return;
    if (btn.dataset.libraryView) show(btn.dataset.libraryView);
    if (btn.dataset.jump) {
      show(btn.dataset.jump);
      panel.querySelector("#libraryQuery").focus();
    }
    if (btn.dataset.move) {
      const index = state.order.findIndex(r => r.id === btn.dataset.id);
      if (index < 0) return;
      const dest = index + (btn.dataset.move === "up" ? -1 : 1);
      if (btn.dataset.move === "remove") state.order.splice(index, 1);
      else if (dest >= 0 && dest < state.order.length) [state.order[index], state.order[dest]] = [state.order[dest], state.order[index]];
      outline();
      const next = panel.querySelector(`[data-id="${btn.dataset.id}"][data-move="${btn.dataset.move}"]:enabled`) ||
        panel.querySelector(`[data-id="${btn.dataset.id}"]:enabled`) || panel.querySelector("[data-jump]");
      next.focus();
    }
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open) { state = null; panel.replaceChildren(); }
  });
})();
