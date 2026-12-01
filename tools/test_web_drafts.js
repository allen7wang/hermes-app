/* Browser acceptance through the same workbench, list and composer as the user. */
"use strict";

const release = "s_release";
const weekly = "s_weekly";
const releaseText = "\n甲方草稿 <b>字面文本</b>\n" + "甲".repeat(170) + " café 关键词";
const weeklyText = "第二段未发送的文字";

function cards(frame = ui) {
  return [...frame.contentDocument.querySelectorAll(".draft-card")];
}

async function openCenter(frame = ui) {
  // On a narrow screen the conversation's Back button reveals the main tabs.
  if (!Array.from(frame.contentDocument.querySelectorAll('a[href="#/"]')).some(a => a.offsetWidth)) {
    await click('.chat-head a[href="#/sessions"]', frame);
  }
  await click('a[href="#/"]', frame);
  await click('a[href="#/drafts"]', frame);
  await element(".drafts-page", frame);
}

async function expectEmpty(frame = ui) {
  await until(() => frame.contentDocument?.querySelector(".drafts-page .empty-state")?.textContent.includes("还没有文字草稿"), "empty draft center");
}

async function testDrafts() {
  await fill("#formURL", gateway);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await openCenter();
  await expectEmpty();
  await navigateSession(release);
  await fill("#draft", releaseText);
  await navigateSession(weekly);
  await fill("#draft", weeklyText);
  // Evict both source conversations from the four inactive-conversation cache.
  for (const id of ["s_api", "s_long", "s_old_01", "s_old_02", "s_old_03"]) await navigateSession(id);
  await click('a[href="#/"]');
  await until(() => ui.contentDocument.querySelector('a[href="#/drafts"]')?.innerText.includes("2 份"), "workbench count");
  await click('a[href="#/drafts"]');
  await until(() => cards().length === 2, "both drafts");
  check(cards()[0].innerText.includes(weeklyText), "last edited first");
  check(cards()[1].querySelector("h2").textContent === "项目发布复盘", "source title survived conversation eviction");
  passed.push("workbench → two composer drafts → recent-first list, including evicted conversations");

  await fetch("/__offline__", { method: "POST" });
  const reads = await proxyCount();
  ui.style.width = "390px";
  ui.style.height = "844px";
  await fill("#draftQuery", "CAFE");
  await until(() => cards().length === 1 && cards()[0].innerText.includes("项目发布复盘"), "folded full-text match beyond snippet");
  await fill("#draftQuery", "找不到的字");
  await until(() => ui.contentDocument.querySelector(".empty-state")?.innerText.includes("没有匹配"), "no results");
  await fill("#draftQuery", "发布复盘");
  await click('[data-act=edit-draft]');
  check((await element("#draftEditor")).value === releaseText, "leading newline and literal markup preserved");
  await fill("#draftEditor", "取消后的内容");
  await click('.modal [data-act=modal-close]');
  await click('[data-act=edit-draft]');
  check((await element("#draftEditor")).value === releaseText, "cancelled edit discarded");
  await fill("#draftEditor", " \n ");
  await click('form[data-form=draft-editor] [type=submit]');
  await element(".modal [role=alert]");
  const revision = releaseText + "\n本页离线编辑 📝";
  await fill("#draftEditor", revision);
  await click('form[data-form=draft-editor] [type=submit]');
  await until(() => !ui.contentDocument.querySelector(".modal"), "offline save");
  await fill("#draftQuery", "");
  await until(() => cards().length === 2 && cards()[0].innerText.includes("项目发布复盘"), "updated order");
  await click('[data-act=discard-draft][data-id=s_weekly]');
  await click('.modal [data-act=modal-close]');
  check(cards().length === 2, "cancel clear keeps both");
  await click('[data-act=discard-draft][data-id=s_weekly]');
  await click('.modal [data-act=modal-confirm]');
  await until(() => cards().length === 1, "only chosen draft removed");
  check(ui.contentDocument.documentElement.scrollWidth <= ui.contentWindow.innerWidth, "no horizontal overflow at 390px");
  check(reads === await proxyCount(), "offline list/search/edit/delete made a gateway request");
  check(!ui.contentWindow.location.hash.includes("发布") && !cards()[0].querySelector("b"), "draft stays literal and out of URL");
  passed.push("390px offline full-text/title search, cancel/save, whitespace validation and confirmed single deletion; zero gateway calls");
  await fetch("/__online__", { method: "POST" });
  await click('.draft-card a[href="#/sessions/s_release"]');
  await until(() => ui.contentDocument.querySelector("#draft")?.value === revision, "exact text in original composer");
  ui.style.width = "1280px";
  await navigateSession(weekly);
  check((await element("#draft")).value === "", "clearing removed only the target composer's draft");
  await fill("#draft", "合成草稿，模拟未保存");
  await fetch("/__hold_stream__", { method: "POST" });
  await click('[data-act=send]');
  await fill("#draft", "发送途中补写");
  await openCenter();
  await click('[data-act=edit-draft][data-id=s_weekly]');
  await fill("#draftEditor", "旧编辑框里的修改");
  await fetch("/__release_stream__", { method: "POST" });
  await until(() => cards()[0]?.innerText.includes("模拟未保存"), "unsaved failure restored behind editor");
  await click('form[data-form=draft-editor] [type=submit]');
  await until(() => ui.contentDocument.querySelector(".modal [role=alert]")?.textContent.includes("已变化"), "stale save rejected");
  check((await element("#draftEditor")).value === "旧编辑框里的修改", "conflict keeps editor text for inspection");
  await click('.modal [data-act=modal-close]');
  await until(() => cards().length === 2 && cards()[0].innerText.includes("发送途中补写"), "both texts recovered");
  await click('.draft-card a[href="#/sessions/s_weekly"]');
  check((await element("#draft")).value === "合成草稿，模拟未保存\n\n发送途中补写", "failure kept both the original and concurrent composer input");
  await fill("#draft", "合成草稿，手动发送");
  await click('[data-act=send]');
  await until(() => Array.from(ui.contentDocument.querySelectorAll(".msg-user:not(.pending)")).some(m => m.textContent.includes("合成草稿，手动发送")) &&
    !ui.contentDocument.querySelector('[data-act=stop]'), "manual send saved");
  await openCenter();
  await until(() => cards().length === 1 && cards()[0].innerText.includes("项目发布复盘"), "sent draft removed");
  passed.push("original composer resumes exact text; unsaved mock reply failure restores draft; manual send clears it");

  await navigateSession(weekly);
  await fetch("/__hold_stream__", { method: "POST" });
  await fill("#draft", "合成草稿，模拟压缩");
  await click('[data-act=send]');
  await fill("#draft", "压缩期间补写的下一条");
  await navigateSession(release);
  await fill("#draft", revision + "\n最后一次编辑");
  await openCenter();
  await fetch("/__release_stream__", { method: "POST" });
  await until(() => cards().length === 2 && cards()[1].querySelector('a[href="#/sessions/s_weekly-c"]'), "compacted ID retained edit order");
  check(cards()[1].innerText.includes("压缩期间补写的下一条"), "in-flight edit preserved under new ID");
  passed.push("stale editor cannot overwrite failure recovery; composer draft follows server session ID change");

  const other = document.createElement("iframe");
  other.src = "/#/drafts";
  document.body.append(other);
  await expectEmpty(other);
  await navigateSession(weekly, other);
  await fill("#draft", "旧标签页未保存", other);
  await fetch("/__hold_stream__", { method: "POST" });
  await click('[data-act=send]', other);
  await navigateSession(release, other);
  await fill("#draft", "甲的另一个标签页", other);
  await openCenter(other);
  await click("[data-act=edit-draft]", other);
  await fill("#draftEditor", "甲正在输入的私有草稿", other);
  other.contentDocument.querySelector("#draftEditor").dispatchEvent(new Event("compositionstart", { bubbles: true }));
  await fetch("/__account_b__", { method: "POST" });
  await click('a[href="#/settings"]');
  await click('[data-act=edit-connection]');
  await until(() => ui.contentDocument.querySelector("form[data-form=connection]")?.innerText.includes("清除本页的未发送文字"), "reset warning");
  const sameDocument = ui.contentDocument;
  await fill("#formKey", "mock-account-b");
  await click('form[data-form=connection] [type=submit]');
  await click('a[href="#/drafts"]');
  await expectEmpty();
  check(ui.contentDocument === sameDocument, "account changed in same document");
  await until(() => other.contentDocument?.querySelector(".empty-state")?.innerText.includes("草稿列表已锁定"), "stale tab locked mid-composition");
  check(!other.contentDocument.querySelector(".modal, .draft-card, #draftEditor, #draftQuery"), "no stale editor, search or results");
  await fetch("/__release_stream__", { method: "POST" });
  // The synthetic account switch rejects the old request. An eventual failure must not
  // repopulate the ordinary composer after its draft workspace was invalidated.
  other.contentWindow.location.hash = "#/sessions/s_weekly";
  await until(() => other.contentDocument.querySelector(".inline-alert") && !other.contentDocument.querySelector('[data-act=stop]'), "delayed stale reply finished");
  check((await element("#draft", other)).value === "", "old failure reinserted cleared private text");
  other.remove();
  await navigateSession(release);
  check((await element("#draft")).value === "", "B cannot reopen A's draft with same session ID");
  await fill("#draft", "账号乙自己的草稿");
  await openCenter();
  await until(() => cards().length === 1 && cards()[0].innerText.includes("账号乙自己的草稿"), "B owns its new draft");
  const previous = ui.contentDocument;
  ui.contentWindow.location.reload();
  await until(() => ui.contentDocument !== previous, "new document");
  await expectEmpty();
  check(!JSON.stringify(localStorage).includes("甲方草稿") && !JSON.stringify(ui.contentWindow.sessionStorage).includes("账号乙自己的草稿"), "draft in persistent storage");
  passed.push("fresh document, reload, same-address account change, reused session ID and stale IME editor isolated");

  localStorage.removeItem("hermes.connectionMode");
  const beforeRelay = await proxyCount();
  ui.src = "/__relay__#/drafts";
  await until(() => ui.contentDocument?.querySelector(".drafts-page .empty-state")?.innerText.includes("工作台中继"), "relay locked at direct entry");
  check(!ui.contentDocument.querySelector(".draft-card, #draftQuery, #draftEditor") && await proxyCount() === beforeRelay, "relay looked up or exposed drafts");
  await navigateSession(weekly);
  await fill("#draft", "中继输入框内的文字");
  await openCenter();
  await until(() => ui.contentDocument.querySelector(".empty-state")?.innerText.includes("草稿列表已锁定"), "relay workbench route locked");
  check(!ui.contentDocument.querySelector(".draft-card") && !ui.contentDocument.body.innerText.includes("中继输入框内的文字"), "relay draft listed");
  passed.push("default relay locks direct and workbench draft entries, including after typing in its ordinary composer");
  return { passed };
}

testDrafts().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
