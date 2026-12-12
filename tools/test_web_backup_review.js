"use strict";

const action = name => '[data-act="' + name + '"]';
const find = selector => ui.contentDocument.querySelector(selector);
const text = selector => find(selector).textContent;
const all = selector => [...ui.contentDocument.querySelectorAll(selector)];

async function select(selector, value) {
  const control = await element(selector);
  control.value = value;
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

async function loadProject(json) {
  const win = ui.contentWindow;
  const input = await element('[data-file="project-backup"]');
  const selection = new win.DataTransfer();
  selection.items.add(new win.File([json], "synthetic.json", { type: "application/json" }));
  input.files = selection.files;
  input.dispatchEvent(new win.Event("change", { bubbles: true }));
  await element(action("inspect-backup"));
}

async function testReview() {
  const original = await proxyCount();
  await click(action("sample-backup"));
  check(text("#backupReview").includes("固定合成样本"), "sample labelled at setup entry");
  check(text("#inspectCount").includes("5 / 5"), "sample comparison groups");
  check(all(".inspect-body mark").map(m => m.textContent).join("") === "上下", "changed span on both sides");
  await click("#inspectChange");
  check(text(".inspect-body mark.located") === "上", "locate original change");
  await click("#inspectChange");
  check(text(".inspect-body mark.located") === "下", "locate peer change");
  await click('[data-mark="done"]');
  await click("#inspectNext");
  check(text(".inspect-summary").includes("笔记不同") && text(".inspect-body").includes("<静音区>"), "next unresolved change");
  await click('[data-mark="flag"]');
  await select("#inspectProgress", "flag");
  check(text("#inspectCount").includes("1 / 5") && text("#inspectCount").includes("已核对 1"), "scope and global progress");
  await click("#inspectReset");
  await select("#inspectStatus", "same");
  check(text("#inspectCount").includes("1 / 5") && text(".inspect-body").includes("虚线"), "same pair filter");
  await click("#inspectClose");
  check(await proxyCount() === original && !find("#backupReview"), "sample was offline and discarded");

  await fill("#formURL", gateway);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await click(".shortcut" + action("sample-backup"));
  check(text("#inspectCount").includes("未核对 5"), "workbench sample reset");
  await click("#inspectClose");
  await click('a[href="#/notebooks"]');
  await click(action("new-document"));
  await fill("#clipProject", "原项目");
  await fill("#documentTitle", "原手记");
  await fill("#documentBody", "只在本页的文字");
  await click('form[data-form=document-editor] [type=submit]');
  await element(".document-card");
  await click('.notebook-page a[href="#/notebooks"]');
  await click(action("import-project"));
  await fetch("/__offline__", {method:"POST"});
  const before = await proxyCount();
  const snapshot = () => JSON.stringify([Object.entries(ui.contentWindow.localStorage), Object.entries(ui.contentWindow.sessionStorage)]);
  const saved = snapshot();
  const body = "\r\n<em>样本原文</em>\n" + "长".repeat(5000) + "末端📝\n";
  const items = Array.from({length: 51}, (_, i) => ({
    kind: "clip", role: "访谈者", title: "样本 " + i, content: "摘录 " + i, note: "笔记 " + i, savedAt: i
  }));
  items[50].content = body;
  items.push({kind:"document", title:"原手记", content:"备份里同名的文字", savedAt:100});
  const backup = JSON.stringify({format:"hermes-workspace-project", version:1, project:"材料 <甲>", items});
  await loadProject(backup);
  await fill("#backupProjectName", "副本乙");
  await click(action("inspect-backup"));
  check(all("[data-inspect-row]").length === 25 && text("#inspectCount").includes("52 / 52"), "first page bound");
  await click('[data-page="1"]');
  await click('[data-page="1"]');
  check(all("[data-inspect-row]").length === 2 && text(".inspect-body") === body, "last page and newlines");
  check(!find(".inspect-body em"), "literal text in review");
  const pane = find("#inspectDetail");
  pane.scrollTop = 700;
  const reading = pane.scrollTop;
  await click('[data-mark="flag"]');
  check(reading > 0 && pane.scrollTop === reading, "marking long text preserves reading position");
  await fill("#inspectQuery","笔记 50");
  check(text("#inspectCount").includes("1 / 52"), "note search");
  await fill("#inspectQuery","末端📝");
  check(text(".inspect-body") === body, "search full content");
  await select("#inspectKind", "document");
  check(!find(".inspect-body") && text("#inspectList").includes("没有符合"), "empty combination");
  await click("#inspectReset");
  await select("#inspectTarget", "0");
  check(text("#inspectCount").includes("待复查 0") && text(".inspect-summary").includes("同名待辨"), "new pair has independent progress");
  check(all(".inspect-body").map(n => n.textContent).join("|") === "备份里同名的文字|只在本页的文字", "same titles are not assumed identical");
  await select("#inspectStatus", "left");
  check(text("#inspectCount").includes("51 / 52") && !text("#inspectDetail").includes("只在本页"), "only in backup");
  ui.style.width = "390px";
  ui.style.height = "844px";
  await select("#inspectTarget", "");
  await select("#inspectProgress","flag");
  check(text(".inspect-body") === body, "return to previous review scope");
  await click('[data-inspect-row="0"]');
  const dialog = find("#backupReview");
  check(dialog.scrollWidth <= dialog.clientWidth && dialog.getBoundingClientRect().right <= ui.contentWindow.innerWidth, "390px without horizontal overflow");
  await click("#inspectBack");
  check(ui.contentDocument.activeElement.hasAttribute("data-inspect-row"), "back to current item");
  await click("#inspectClose");
  check(find("#backupProjectName").value === "副本乙" && saved === snapshot(), "form and storage unchanged");
  await click(action("inspect-backup"));
  check(text("#inspectCount").includes("未核对 52"), "new preview has fresh progress");
  await click("#inspectClose");
  await click('form[data-form=project-import] [type=submit]');
  await until(() => find(".notebook-page h1")?.textContent === "副本乙", "explicit restore still works");
  check(all(".clip-card").length === 52, "review never filtered the restored project");
  await click(action("compare-project"));
  check(find("#inspectSource").value === "1" && find('#inspectTarget option[value="1"]').disabled, "current project is source, no self-comparison");
  check(find("#inspectTarget").value === "0" && text(".inspect-summary").includes("同名待辨"), "compare two projects after restore");
  await select("#inspectProgress", "todo");
  await click('[data-mark="done"]');
  check(text("#inspectCount").includes("51 / 52") && text(".inspect-summary").includes("仅左侧"), "advance in pending review");
  await select("#inspectProgress", "done");
  await click('[data-mark="done"]');
  check(!find(".inspect-body") && text("#inspectCount").includes("未核对 52"), "undo last mark within a filter");
  check(await proxyCount() === before, "local inspection called gateway");
  passed.push("sample + workbench, 52-item actual v1 preview, exact text, filters, paging, mobile, isolated marks, explicit restore and project comparison offline");
  const other = document.createElement("iframe");
  other.src = "/#/notebooks";
  document.body.append(other);
  await element(".notebook-page", other);
  await click('a[href="#/settings"]', other);
  await click(action("edit-connection"), other);
  await fill("#formKey","mock-account-b", other);
  await click("form[data-form=connection] [type=submit]", other);
  await until(() => !find("#backupReview") && find(".notebook-page .empty-state")?.textContent.includes("已锁定"), "account switch clears reader");
  check(!ui.contentDocument.body.textContent.includes("只在本页"), "no stale project text");
  other.remove();
  passed.push("same-address profile change closed active reader and cleared private content");
  return { passed };
}

testReview().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
