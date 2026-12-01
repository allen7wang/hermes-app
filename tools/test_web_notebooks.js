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

async function navigateSession(id, frame = ui) {
  await click('a[href="#/sessions"]', frame);
  await until(() => frame.contentWindow.location.hash === "#/sessions" && !frame.contentDocument.querySelector(".chat-title"), "session list");
  const selector = 'a[href="#/sessions/' + id + '"]';
  const row = await element(selector, frame);
  const title = row.querySelector("strong").textContent;
  await click(selector, frame);
  await until(() => frame.contentDocument.querySelector(".chat-title h1")?.textContent === title &&
    frame.contentDocument.querySelector(".msg-assistant [data-act=clip-message]"), "loaded " + id);
}

async function capture(project, note, frame = ui) {
  await click(".msg-assistant [data-act=clip-message]", frame);
  const source = (await element(".clip-preview summary", frame)).textContent;
  await click(".clip-preview summary", frame);
  const text = (await element(".clip-preview .clip-text", frame)).textContent;
  await fill("#clipProject", project, frame);
  await fill("#clipNote", note, frame);
  await click("form[data-form=clip-editor] [type=submit]", frame);
  await element(".modal a", frame);
  return { source, text };
}

async function proxyCount() {
  return (await fetch("/__calls__")).json();
}

// Only the test runner opens this fixture. Match the legacy schema so a regression
// to the old address-based lookup would surface the synthetic foreign project.
async function legacyFixture(seed) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("hermes.project-notebooks", 1);
    open.onerror = () => reject(open.error);
    open.onupgradeneeded = () => {
      const s = open.result.createObjectStore("clips", { keyPath: "id", autoIncrement: true });
      s.createIndex("project", ["scope", "project"]);
      s.createIndex("source", ["scope", "project", "sessionId", "messageId"], { unique: true });
    };
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("clips", seed ? "readwrite" : "readonly");
      const store = tx.objectStore("clips");
      if (seed) store.add({ scope: "custom " + gateway, project: "旧版甲资料", title: "合成旧会话",
        role: "Hermes", content: "旧版甲正文", note: "旧版甲笔记", sessionId: "s_weekly", messageId: "1", revision: 1, savedAt: 1 });
      const read = store.getAll();
      tx.oncomplete = () => { db.close(); resolve(read.result); };
      tx.onabort = () => reject(tx.error);
    };
  });
}

async function run() {
  const project = "研究 / A&B";
  const legacy = await legacyFixture(true);
  const notes = ["第一份笔记\n保留依据", "跨会话对照"];
  await fill("#formURL", gateway);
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
  const firstProjectLink = ui.contentWindow.location.hash;
  check(!decodeURIComponent(firstProjectLink).includes(project), "project name should not be in browser history");
  await click("[data-act=edit-clip]");
  const revised = "核对后的笔记\n保留换行";
  await fill("#clipNote", revised);
  await click("form[data-form=clip-editor] [type=submit]");
  await until(() => ui.contentDocument.querySelector(".clip-note .clip-text")?.textContent === revised, "saved note");
  passed.push("edit offline in the current document without opening historical storage");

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
  await until(() => ui.contentDocument.querySelectorAll(".notebook-page .group-row").length === 1, "one remaining project");
  await click(".notebook-page .group-row");
  await until(() => ui.contentDocument.querySelector(".clip-card h2")?.textContent === titles[1], "original project kept second clip");
  check(await proxyCount() === before, "local reads, edits, export and deletion issued a proxy request");
  passed.push("390×844 width, export, move, cancel and confirm removal; all notebook operations made zero API calls");

  await fetch("/__online__", { method: "POST" });
  const other = document.createElement("iframe");
  other.src = "/" + firstProjectLink;
  document.body.append(other);
  await until(() => other.contentDocument?.querySelector(".empty-state")?.textContent.includes("还没有项目摘录"), "fresh document ignores A deep link");
  check(other.contentWindow.location.hash === "#/notebooks", "foreign link canonicalized");
  await navigateSession("s_release", other);
  await capture("甲另一窗口", "甲的其他页笔记", other);
  await click(".modal a", other);
  await click("[data-act=edit-clip]", other);
  await fill("#clipNote", "旧编辑界面", other);

  // Keep the address, connection label, project name and session/message IDs identical.
  // Only the existing connection form's synthetic gateway credential changes.
  await fetch("/__account_b__", { method: "POST" });
  await click('a[href="#/settings"]');
  await click('[data-act=edit-connection]');
  check((await element("#formURL")).value === gateway, "same gateway");
  await fill("#formKey", "mock-account-b");
  const documentBeforeSwitch = ui.contentDocument;
  await click('form[data-form=connection] [type=submit]');
  await click('a[href="#/notebooks"]');
  await until(() => ui.contentDocument.querySelector(".empty-state")?.textContent.includes("还没有项目摘录"), "B starts empty");
  check(ui.contentDocument === documentBeforeSwitch, "same-document account change tested");
  await until(() => !other.contentDocument.querySelector(".modal") && other.contentDocument.body.innerText.includes("摘录本已锁定"), "stale A editor locked on storage change");
  check(!other.contentDocument.body.innerText.includes("甲另一窗口") && !other.contentDocument.querySelector("[data-act=export-notebook]"), "no stale title or export");
  other.remove();
  for (const link of [firstProjectLink, "#/notebooks/" + encodeURIComponent("旧版甲资料")]) {
    ui.contentWindow.location.hash = link;
    await until(() => ui.contentWindow.location.hash === "#/notebooks", "deep link blocked");
    check(!ui.contentDocument.querySelector(".clip-card, .notebook-page .group-row, [data-act=export-notebook]"), "no inherited names, clips or download");
  }
  await navigateSession("s_weekly");
  const own = await capture(project, "乙独有的笔记");
  check(own.text === "仅合成账号乙的回复", "gateway accepted B and returned B fixture");
  await click(".modal a");
  await until(() => ui.contentDocument.querySelector(".clip-note .clip-text")?.textContent === "乙独有的笔记", "B reads its new temporary entry");
  check(ui.contentDocument.querySelectorAll(".clip-card").length === 1, "B sees only its entry");
  passed.push("two synthetic accounts, same address and matching IDs: old links, names, notes and stale editor isolated; B can capture anew");

  const previous = ui.contentDocument;
  ui.contentWindow.location.reload();
  await until(() => ui.contentDocument !== previous && ui.contentDocument.querySelector(".empty-state")?.textContent.includes("还没有项目摘录"), "reload starts empty");
  check(ui.contentDocument.body.innerText.includes("可验证的账号标识"), "fallback explained at real entry");
  check(JSON.stringify(await legacyFixture(false)) === JSON.stringify(legacy), "old synthetic database untouched");

  // The workbench injects only a relay URL. Open its local route without any gateway request.
  const readsBeforeRelay = await proxyCount();
  localStorage.removeItem("hermes.connectionMode");
  ui.src = "/__relay__#/notebooks/" + encodeURIComponent("旧版甲资料");
  await until(() => ui.contentDocument.querySelector(".notebook-page")?.innerText.includes("工作台中继未提供"), "anonymous relay locked");
  check(!ui.contentDocument.querySelector(".clip-card, .notebook-page .group-row, [data-act=export-notebook]"), "no relay reads or exports");
  check(ui.contentWindow.location.hash === "#/notebooks" && (await proxyCount()) === readsBeforeRelay, "relay exposes no legacy route or lookup");
  await navigateSession("s_weekly");
  const readsBeforeClick = await proxyCount();
  await click(".msg-assistant [data-act=clip-message]");
  await until(() => ui.contentDocument.querySelector(".modal")?.innerText.includes("工作台中继未提供"), "relay capture locked");
  check(!ui.contentDocument.querySelector("#clipProject, #clipNote") && (await proxyCount()) === readsBeforeClick, "relay capture denied locally");
  passed.push("reload starts empty, legacy records unmodified, relay blocks both reading and capture without identity requests");
  return { passed, exportText: [...titles, one.text, two.text, revised, notes[1]] };
}

run().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
