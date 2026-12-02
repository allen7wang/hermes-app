/* Drive the actual workbench and session menu. All gateway responses use local fixtures. */
"use strict";

const modalText = (frame = ui) => frame.contentDocument.querySelector(".modal")?.innerText || "";
const choices = (frame = ui) => [...frame.contentDocument.querySelectorAll(".export-row")];

async function openPicker(frame = ui) {
  await click('[data-menu=chat]', frame);
  await click('[data-act=select-export]', frame);
  await element("#exportQuery", frame);
}

async function filter(text, count, frame = ui) {
  const previous = frame.contentDocument.querySelector("#exportQuery");
  await fill("#exportQuery", text, frame);
  await until(() => frame.contentDocument.querySelector("#exportQuery") !== previous &&
    choices(frame).length === count, "filtered to " + count + " rows");
}

async function selectOnlyMatch(text, frame = ui) {
  await filter(text, 1, frame);
  await click(".export-row input", frame);
}

async function checkExports() {
  await fill("#formURL", gateway);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await navigateSession("s_release");
  await fill("#draft", "不应进入汇编的待发草稿");
  await fetch("/__offline__", { method: "POST" });
  const before = await proxyCount();
  await openPicker();
  check(choices().length === 7 && !modalText().includes("You are Hermes."), "only visible messages offered");
  check(ui.contentDocument.querySelector('[data-act=export-review]').disabled, "nothing preselected");
  await selectOnlyMatch("本轮未执行");
  await filter("全文定位", 1);
  check(!choices()[0].innerText.includes("全文定位"), "full-text match outside snippet");
  await click('[data-act=export-select-matches]');
  await selectOnlyMatch("帮我检查");
  await filter("不存在的合成关键词", 0);
  check(modalText().includes("3 条在筛选外"), "hidden selection count");
  await click('[data-act=export-review]');
  const preview = (await element(".export-preview")).textContent;
  const first = "## 我\n\n```text\n帮我检查新版本的发布准备情况。";
  const long = "## Hermes\n\n``````text\n**发布前检查结果**";
  const failed = "## Hermes（本轮未执行）\n\n```text\n推送前需要你的审批";
  check(preview.startsWith("# 项目发布复盘\n\n" + first) && preview.indexOf(long) > 0 &&
    preview.indexOf(failed) > preview.indexOf(long), "conversation order and original role labels");
  check(preview.includes("全文定位🎯\n<em>字面文本</em>\n`````\n末行\n\n``````") &&
    !ui.contentDocument.querySelector(".export-preview em"), "literal text, nested fences and final newline");
  for (const excluded of ["On branch release", "顺便推送发布分支。", "You are Hermes.", "待发草稿"]) {
    check(!preview.includes(excluded), "unselected content in preview: " + excluded);
  }
  await click('[data-act=export-back]');
  check(ui.contentDocument.querySelector("#exportQuery").value === "不存在的合成关键词" &&
    modalText().includes("已选 3 条"), "back retains selection and query");
  await filter("", 7);
  await click("#exportRow-0");
  check(modalText().includes("已选 2 条"), "single deselection");
  await click("#exportRow-0");
  ui.style.width = "390px";
  ui.style.height = "844px";
  await click('[data-act=export-review]');
  check((await element(".export-preview")).textContent === preview, "narrow preview identical");
  check(ui.contentDocument.querySelector(".modal").scrollWidth <= ui.contentDocument.querySelector(".modal").clientWidth, "no horizontal modal overflow");
  await click('[data-act=export-download]');
  await until(() => !ui.contentDocument.querySelector(".modal"), "download returned to session");
  check((await element("#draft")).value === "不应进入汇编的待发草稿", "draft preserved");
  await openPicker();
  check(modalText().includes("已选 0 条"), "reopen starts empty");
  await click('[data-act=export-select-matches]');
  await click('[data-act=export-clear]');
  check(modalText().includes("已选 0 条"), "clear selection");
  await click('.modal [data-act=modal-close]');
  check(await proxyCount() === before, "offline selection or download called gateway");
  passed.push("desktop and 390×844, reverse selection, full-text search, hidden selection, back/clear/cancel, literal preview and download; zero gateway calls");
  await fetch("/__online__", { method: "POST" });
  ui.style.width = "1280px";
  await navigateSession("s_long");
  await openPicker();
  check(choices().length === 100 && modalText().includes("更早的消息"), "loaded-window boundary");
  const beforeOlder = await proxyCount();
  await filter("巡检第 1 轮", 0);
  check(await proxyCount() === beforeOlder, "search fetched older rows");
  await click('.modal [data-act=modal-close]');
  await click('[data-act=older]');
  await until(() => ui.contentDocument.querySelectorAll(".timeline [data-mid]").length === 130, "manually loaded older rows");
  await openPicker();
  check(choices().length === 130, "new selection starts from enlarged window");
  await filter("巡检第 1 轮", 2);
  await click('[data-act=export-select-matches]');
  await click('[data-act=export-review]');
  const old = (await element(".export-preview")).textContent;
  check(old.includes("巡检第 1 轮：请检查磁盘和服务") && !old.includes("巡检第 2 轮"), "manual old-history selection");
  await click('[data-act=export-back]');
  await click('.modal [data-act=modal-close]');
  await click('[data-act=conv-search]');
  await fill("#messageSearch", "巡检");
  await until(() => ui.contentDocument.querySelector(".search-results-head")?.innerText.includes("130"), "original 5.0.1 search still counts all rows");
  await click("#searchNext");
  await until(() => ui.contentDocument.querySelector(".search-results-head")?.innerText.includes("第 2/3 页"), "original result pagination");
  passed.push("100 loaded rows, explicit load to 130, older messages available in fresh picker and original search pagination intact");

  const other = document.createElement("iframe");
  other.src = "/#/sessions/s_weekly";
  document.body.append(other);
  await element(".msg-assistant [data-act=clip-message]", other);
  await openPicker(other);
  await selectOnlyMatch("三篇论文", other);
  await click('[data-act=export-review]', other);
  const foreign = (await element(".export-preview", other)).textContent;
  await fetch("/__account_b__", { method: "POST" });
  await click('a[href="#/settings"]');
  await click('[data-act=edit-connection]');
  await fill("#formKey", "mock-account-b");
  await click('form[data-form=connection] [type=submit]');
  await until(() => !other.contentDocument.querySelector(".modal"), "old preview invalidated");
  await click('[data-menu=chat]', other);
  await click('[data-act=select-export]', other);
  await until(() => modalText(other).includes("已锁定"), "stale document blocks new picker");
  check(!other.contentDocument.querySelector('[data-act=export-download], .export-preview, #exportQuery'), "no stale export actions");
  other.remove();
  await navigateSession("s_weekly");
  await openPicker();
  check(modalText().includes("已选 0 条"), "same session ID, B starts with empty selection");
  await selectOnlyMatch("仅合成账号乙的回复");
  await click('[data-act=export-review]');
  const own = (await element(".export-preview")).textContent;
  check(own !== foreign && own.includes("仅合成账号乙的回复") && !own.includes("三篇论文"), "only B's selected content");
  const previous = ui.contentDocument;
  ui.contentWindow.location.reload();
  await until(() => ui.contentDocument !== previous && ui.contentDocument.querySelector(".msg-assistant"), "reload conversation");
  await openPicker();
  check(modalText().includes("已选 0 条"), "reload dropped selection");
  passed.push("same-address synthetic accounts and matching session ID, stale preview closes and locks; new account and reload start empty");

  localStorage.removeItem("hermes.connectionMode");
  ui.src = "/__relay__#/sessions/s_weekly";
  await until(() => ui.contentDocument.URL.includes("/__relay__") && ui.contentDocument.querySelector(".msg-assistant"), "default workbench session");
  const relayReads = await proxyCount();
  await click('[data-menu=chat]');
  await click('[data-act=select-export]');
  await until(() => modalText().includes("工作台中继未提供"), "default relay locked");
  check(!ui.contentDocument.querySelector("#exportQuery, .export-preview") && await proxyCount() === relayReads, "relay exposed selection or looked up identity");
  passed.push("default workbench session menu locks selected export locally");
  return { passed, preview };
}

checkExports().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
