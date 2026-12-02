/* Local fixture, using the same workbench, notebooks and text composers as the user. */
"use strict";

const results = (frame = ui) => [...frame.contentDocument.querySelectorAll(".workspace-result")];

async function openSearch(frame = ui) {
  await click('a[href="#/"]', frame);
  await click('a[href="#/search"]', frame);
  await element("#workspaceQuery", frame);
}

async function query(value, count, frame = ui) {
  const field = await element("#workspaceQuery", frame);
  await fill("#workspaceQuery", value, frame);
  await until(() => frame.contentDocument.querySelector("#workspaceQuery") !== field &&
    results(frame).length === count, "search result count " + count);
}

async function searchTest() {
  await fill("#formURL", gateway);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await navigateSession("s_release");
  const project = "甲方 <材料>";
  const draft = "\n开头\n" + "甲".repeat(210) + "共同线索 <b>草稿</b>\n末行";
  const note = "<em>共同线索</em>\n" + "乙".repeat(210) + "Review.[x] 📝";
  const one = await capture(project, note);
  await click('.modal [data-act=modal-close]');
  await fill("#draft", draft);
  await navigateSession("s_weekly");
  await capture("共同线索丙项目", "乙方笔记");
  await click('.modal [data-act=modal-close]');
  await openSearch();
  check(results().length === 0 && !ui.contentDocument.querySelector(".result-full"), "blank query lists nothing");
  await query("共同线索", 3);
  await fetch("/__offline__", { method: "POST" });
  const before = await proxyCount();
  check(ui.contentDocument.querySelector("#workspaceScope-clip").textContent.includes("2") &&
    ui.contentDocument.querySelector("#workspaceScope-draft").textContent.includes("1"), "type counts");
  await click("#workspaceScope-draft");
  await until(() => results().length === 1, "draft scope");
  await click(".result-toggle");
  check((await element(".result-full .clip-text")).textContent === draft, "full draft kept leading newline and literal markup");
  check(!ui.contentDocument.querySelector(".result-full b, .result-full textarea, .result-full a"), "read-only literal draft");
  ui.style.width = "390px";
  ui.style.height = "844px";
  await click("#workspaceScope-clip");
  await query("review.[x]", 1);
  check(results()[0].querySelector("mark").textContent === "Review.[x]" &&
    results()[0].textContent.includes("笔记") && results()[0].textContent.includes(project), "literal note match beyond snippet and project provenance");
  await click(".result-toggle");
  check((await element(".result-full > .clip-text")).textContent === one.text &&
    (await element(".result-full .clip-note .clip-text")).textContent === note, "full source and note are exact");
  check(!ui.contentDocument.querySelector(".result-full em") &&
    ui.contentDocument.documentElement.scrollWidth <= ui.contentWindow.innerWidth, "literal note and no narrow overflow");
  await click(".result-toggle");
  check(!ui.contentDocument.querySelector(".result-full"), "collapse");
  await query("项目发布复盘", 1);
  await click("#workspaceScope-all");
  await until(() => results().length === 2, "source title matches clip and draft");
  await query(one.text.slice(0, 5), 1);
  check(results()[0].textContent.includes("摘录正文"), "clip content match");
  await query("顺便推送发布分支", 0);
  check(ui.contentDocument.querySelector(".empty-state")?.innerText.includes("没有匹配"), "uncaptured remote message excluded");
  await query("   ", 0);
  check(!ui.contentDocument.querySelector(".workspace-filters"), "empty query clears prior state");
  check(ui.contentWindow.location.hash === "#/search" && await proxyCount() === before, "offline search queried gateway or put keyword in URL");
  passed.push("workbench entry; cross-project and draft hits; full-note highlight, exact read-only detail and 390×844 layout; zero gateway calls while searching offline");
  ui.style.width = "1280px";
  await fetch("/__online__", { method: "POST" });

  // Changes made through the original notebook and composer are reflected on next search.
  await click('a[href="#/"]');
  await click('a[href="#/notebooks"]');
  const projectLink = await until(() => [...ui.contentDocument.querySelectorAll(".notebook-page .group-row")].find(a => a.textContent.includes(project)), "project row");
  projectLink.click();
  await click('[data-act=edit-clip]');
  await fill("#clipNote", "修订后的独有笔记");
  await click('form[data-form=clip-editor] [type=submit]');
  await until(() => ui.contentDocument.querySelector(".clip-note")?.textContent.includes("修订后"), "updated note in source");
  await navigateSession("s_release");
  check((await element("#draft")).value === draft, "reading did not alter original draft");
  await fill("#draft", "");
  await openSearch();
  await query("review.[x]", 0);
  await query("修订后", 1);
  await query("共同线索", 1);
  check(results()[0].textContent.includes("丙项目"), "edited note and cleared draft no longer match");
  passed.push("source edits and cleared draft reflected without stale results");

  // Two original captures plus 49 short, serial captures give the UI a real second page.
  await navigateSession("s_weekly");
  for (let i = 1; i <= 49; i++) {
    await capture("分页资料 " + i, "分页测试");
    await click('.modal [data-act=modal-close]');
  }
  await openSearch();
  await query("hermes", 50);
  check(ui.contentDocument.querySelector(".workspace-search [role=status]").textContent.includes("51 条"), "complete match count");
  await click("#workspaceNext");
  await until(() => results().length === 1 && results()[0].textContent.includes("分页资料 49"), "last hit on second page");
  await click(".result-toggle");
  check((await element(".result-full")).textContent.includes("分页测试"), "read beyond first page");
  await click("#workspacePrev");
  await until(() => results().length === 50, "previous page");
  await click("#workspaceNext");
  await query("修订后", 1);
  check(!ui.contentDocument.querySelector("#workspaceNext"), "query change resets page and detail");
  await click(".result-toggle");
  passed.push("51 real captures opened from 50+1 result pages in original order; changing keyword resets page");

  const other = document.createElement("iframe");
  other.src = "/#/search";
  document.body.append(other);
  await element("#workspaceQuery", other);
  await query("修订后", 0, other);
  await fetch("/__account_b__", { method: "POST" });
  await click('a[href="#/settings"]', other);
  await click('[data-act=edit-connection]', other);
  await fill("#formKey", "mock-account-b", other);
  await click('form[data-form=connection] [type=submit]', other);
  await until(() => ui.contentDocument.querySelector(".workspace-search .empty-state")?.textContent.includes("已锁定"), "old reader locks on cross-document switch");
  check(!ui.contentDocument.querySelector("#workspaceQuery, .workspace-result, .result-full") &&
    !ui.contentDocument.body.innerText.includes("修订后"), "old query, preview and results cleared");
  await navigateSession("s_weekly", other);
  await fill("#draft", "账号乙唯一草稿", other);
  // On a narrow frame the chat back button reveals the main navigation.
  await click('.chat-head a[href="#/sessions"]', other);
  await openSearch(other);
  await query("修订后", 0, other);
  await query("账号乙唯一", 1, other);
  check(results(other)[0].dataset.kind === "draft", "B reads only its own material");
  const countBeforeReload = await proxyCount();
  const previous = other.contentDocument;
  other.contentWindow.location.reload();
  await until(() => other.contentDocument !== previous && other.contentDocument.querySelector("#workspaceQuery"), "fresh direct search");
  await query("账号乙唯一", 0, other);
  check(await proxyCount() === countBeforeReload, "direct search checked gateway on reload");
  other.remove();
  passed.push("two documents, same gateway and reused session IDs: open reader invalidated, new account isolated, reload and direct local route start empty");

  localStorage.removeItem("hermes.connectionMode");
  const beforeRelay = await proxyCount();
  ui.src = "/__relay__#/search";
  await until(() => ui.contentDocument?.querySelector(".workspace-search .empty-state")?.textContent.includes("工作台中继未提供"), "default relay lock");
  check(!ui.contentDocument.querySelector("#workspaceQuery, .workspace-result") && await proxyCount() === beforeRelay, "relay lookup or data exposure");
  passed.push("default relay locks direct search locally");
  return { passed };
}

searchTest().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
