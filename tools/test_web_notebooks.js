/* Loaded by the local-only Python fixture. Interact with the served app through its rendered DOM. */
"use strict";

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const ui = document.querySelector("#ui");
const passed = [];

async function until(condition, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = condition();
    if (value) return value;
    await pause(40);
  }
  throw Error("Timed out: " + label + " at " + ui.contentWindow.location.hash + " " + (ui.contentDocument.querySelector(".modal")?.innerText || ""));
}

function check(value, label) {
  if (!value) throw Error(label);
}

function element(selector, frame = ui) {
  return until(() => Array.from(frame.contentDocument.querySelectorAll(selector))
    .find(item => !item.disabled && item.getBoundingClientRect().width > 0), selector);
}

async function click(selector, frame = ui) {
  const item = await element(selector, frame);
  item.scrollIntoView({ block: "nearest" });
  item.click();
}

async function fill(selector, value, frame = ui) {
  const field = await element(selector, frame);
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

async function navigateSession(id) {
  await click('a[href="#/sessions"]');
  await until(() => ui.contentWindow.location.hash === "#/sessions" && !ui.contentDocument.querySelector(".chat-title"), "session list");
  const selector = 'a[href="#/sessions/' + id + '"]';
  const row = await element(selector);
  const title = row.querySelector("strong").textContent;
  await click(selector);
  await until(() => ui.contentDocument.querySelector(".chat-title h1")?.textContent === title &&
    ui.contentDocument.querySelector(".msg-assistant [data-act=clip-message]"), "loaded " + id);
}

async function capture(project, note) {
  await click(".msg-assistant [data-act=clip-message]");
  const source = (await element(".clip-preview summary")).textContent;
  await click(".clip-preview summary");
  const text = (await element(".clip-preview .clip-text")).textContent;
  await fill("#clipProject", project);
  await fill("#clipNote", note);
  await click("form[data-form=clip-editor] [type=submit]");
  await element(".modal a");
  return { source, text };
}

async function openLocal(frame, url) {
  const previous = frame.contentDocument;
  frame.src = url;
  await until(() => frame.contentDocument !== previous &&
    frame.contentDocument.querySelector(".notebook-page .clip-card"), "reopened local project");
}

async function proxyCount() {
  return (await fetch("/__calls__")).json();
}

async function run() {
  const project = "研究 / A&B";
  const url = "/#/notebooks/" + encodeURIComponent(project);
  const notes = ["第一份笔记\n保留依据", "跨会话对照"];
  await fill("#formURL", bases[0]);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await click('a[href="#/notebooks"]');
  await until(() => ui.contentDocument.querySelector(".empty-state")?.textContent.includes("还没有项目摘录"), "empty notebook shelf");
  await navigateSession("s_release");
  const one = await capture(project, notes[0]);
  await click(".modal [data-act=modal-close]");
  await click(".msg-assistant [data-act=clip-message]");
  await fill("#clipProject", project);
  await fill("#clipNote", "重复保存的测试");
  await click("form[data-form=clip-editor] [type=submit]");
  await until(() => ui.contentDocument.querySelector(".modal [role=alert]")?.textContent.includes("已在该项目"), "duplicate rejected");
  check(ui.contentDocument.querySelector("#clipNote").value === "重复保存的测试", "failed save keeps input");
  await click(".modal [data-act=modal-close]");
  await navigateSession("s_weekly");
  const two = await capture(project, notes[1]);
  await click(".modal a");
  await until(() => ui.contentDocument.querySelectorAll(".clip-card").length === 2, "two clips in same project");
  const cards = Array.from(ui.contentDocument.querySelectorAll(".clip-card"));
  check(cards[0].querySelector(".clip-text").textContent === one.text &&
        cards[1].querySelector(".clip-text").textContent === two.text, "full snapshots in save order");
  const titles = cards.map(card => card.querySelector("h2").textContent);
  check(titles[0] !== titles[1], "distinct session titles");
  passed.push("workbench → two conversations → one project with provenance and notes; duplicate rejected");

  await fetch("/__offline__", { method: "POST" });
  const before = await proxyCount();
  // A fresh document exercises direct navigation, persisted IndexedDB and startup with an unavailable gateway.
  const previous = ui.contentDocument;
  ui.contentWindow.location.reload();
  await until(() => ui.contentDocument !== previous && ui.contentDocument.readyState === "complete" &&
    ui.contentDocument.querySelectorAll(".clip-card").length === 2, "project after reload");
  const other = document.createElement("iframe");
  document.body.append(other);
  await openLocal(other, url);
  await click("[data-act=edit-clip]", other);
  await fill("#clipNote", "旧页输入", other);
  await click("[data-act=edit-clip]");
  const revised = "核对后的笔记\n保留换行";
  await fill("#clipNote", revised);
  await click("form[data-form=clip-editor] [type=submit]");
  await until(() => ui.contentDocument.querySelector(".clip-note .clip-text")?.textContent === revised, "saved note");
  await click("form[data-form=clip-editor] [type=submit]", other);
  await until(() => other.contentDocument.querySelector(".modal [role=alert]")?.textContent.includes("已变更"), "stale edit rejected");
  check(other.contentDocument.querySelector("#clipNote").value === "旧页输入", "stale editor retained input");
  other.remove();
  passed.push("reopened local snapshots with mock gateway offline; stale second editor could not overwrite note");

  ui.style.width = "390px";
  ui.style.height = "844px";
  await click("[data-act=export-notebook]");
  await click("[data-act=edit-clip]");
  await fill("#clipProject", "下一阶段");
  await click("form[data-form=clip-editor] [type=submit]");
  await until(() => ui.contentDocument.querySelector(".notebook-page h1")?.textContent === "下一阶段" &&
    ui.contentDocument.querySelectorAll(".clip-card").length === 1, "move to second project");
  await click('[data-act=delete-clip]');
  await click(".modal [data-act=modal-close]");
  check(ui.contentDocument.querySelectorAll(".clip-card").length === 1, "remove cancelled");
  await click("[data-act=delete-clip]");
  await click(".modal [data-act=modal-confirm]");
  await until(() => ui.contentDocument.querySelector(".empty-state")?.textContent.includes("暂无摘录"), "remove confirmed");
  await click('.notebook-page a[href="#/notebooks"]');
  await until(() => ui.contentDocument.querySelectorAll(".notebook-page .group-row").length === 1, "one remaining project");
  await click(".notebook-page .group-row");
  await until(() => ui.contentDocument.querySelector(".clip-card h2")?.textContent === titles[1], "original project kept second clip");
  check(await proxyCount() === before, "local reads, edits, export and deletion issued a proxy request");
  passed.push("390×844 width, export, move, cancel and confirm removal; all notebook operations made zero API calls");

  await fetch("/__online__", { method: "POST" });
  await click('a[href="#/settings"]');
  await click('[data-act=edit-connection]');
  await fill("#formURL", bases[1]);
  await click('form[data-form=connection] [type=submit]');
  await click('a[href="#/notebooks"]');
  await until(() => ui.contentDocument.querySelector(".empty-state")?.textContent.includes("还没有项目摘录"), "connection isolation");
  passed.push("second mock connection has an empty shelf for the same browser origin");
  return { passed, exportText: [...titles, one.text, two.text, revised, notes[1]] };
}

run().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
