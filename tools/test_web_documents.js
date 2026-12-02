/* Drive the released notebook and search routes with synthetic project material. */
"use strict";

const action = name => '[data-act="' + name + '"]';
const submit = 'form[data-form=document-editor] [type=submit]';
const cards = () => [...ui.contentDocument.querySelectorAll(".document-card")];

async function openBook(name) {
  await click('.notebook-page a[href="#/notebooks"]');
  const row = await until(() => [...ui.contentDocument.querySelectorAll(".notebook-page .group-row")]
    .find(el => el.querySelector("strong")?.textContent === name), "shelf row " + name);
  row.click();
  await until(() => ui.contentDocument.querySelector(".notebook-page h1")?.textContent === name, "open " + name);
}

async function newMaterial(project, title, content) {
  await click(action("new-document"));
  await fill("#clipProject", project);
  await fill("#documentTitle", title);
  await fill("#documentBody", content);
  await click(submit);
}

async function documentTest() {
  const project = "调研手记";
  const title = "复盘 [提纲]";
  const content = "\n访谈回顾\n" + "乙".repeat(150) + "关键词 <em>保留原样</em>\n````\n末行\n";
  const revised = content + "核对完成\n";
  await fill("#formURL", gateway);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await click('a[href="#/notebooks"]');
  await element(action("new-document"));
  await fetch("/__offline__", { method: "POST" });
  const before = await proxyCount();
  await newMaterial(project, title, "   ");
  check((await element(".modal [role=alert]")).textContent.includes("正文"), "blank body rejected");
  const tooLong = "甲".repeat(20001);
  await fill("#documentBody", tooLong);
  await click(submit);
  check((await element("#documentBody")).value === tooLong && !cards().length, "long paste remains editable after failed save");
  await fill("#documentBody", content);
  await click(submit);
  await until(() => cards()[0]?.querySelector(".clip-text")?.textContent === content, "create first document without any session");
  check(!ui.contentDocument.querySelector(".document-card em"), "body was interpreted as markup");
  const book = ui.contentWindow.location.hash;
  check(!decodeURIComponent(book).includes(project), "private name in notebook URL");

  await click(action("edit-document"));
  check((await element("#documentBody")).value === content, "leading newline survives editing");
  await fill("#documentBody", "取消修改");
  await click(".modal " + action("modal-close"));
  check(cards()[0].querySelector(".clip-text").textContent === content, "cancel kept original");
  await click(action("edit-document"));
  await fill("#documentBody", revised);
  await click(submit);
  await until(() => cards()[0]?.querySelector(".clip-text").textContent === revised, "edit current project");
  await newMaterial("待归类", "外部提纲", "只在别处");
  await until(() => ui.contentDocument.querySelector(".notebook-page h1")?.textContent === "待归类", "new project");
  await click(action("edit-document"));
  await fill("#clipProject", project);
  await click(submit);
  await until(() => cards().length === 2 && ui.contentWindow.location.hash === book, "move into preexisting project");
  await click('.notebook-page a[href="#/notebooks"]');
  await until(() => ui.contentDocument.querySelectorAll(".notebook-page .group-row").length === 1, "empty project pruned");
  await click(".notebook-page .group-row");
  await until(() => cards().length === 2, "reopen project");
  cards()[1].querySelector(action("delete-document")).click();
  await click(".modal " + action("modal-close"));
  check(cards().length === 2, "cancelled removal");
  cards()[1].querySelector(action("delete-document")).click();
  await click(".modal " + action("modal-confirm"));
  await until(() => cards().length === 1, "confirmed removal");
  check(await proxyCount() === before, "offline project operations made a gateway call");
  passed.push("offline shelf → first document without a conversation; literal text, validation, revision, move, cancel and confirm deletion with zero gateway requests");

  await fetch("/__online__", { method: "POST" });
  await navigateSession("s_release");
  const clip = await capture(project, "合成摘录笔记");
  await click(".modal a");
  await until(() => ui.contentDocument.querySelectorAll(".clip-card").length === 2, "document and clip share project");
  const sourceTitle = ui.contentDocument.querySelector(".clip-card:not(.document-card) h2").textContent;
  await click(action("export-notebook"));
  await click('a[href="#/"]');
  await click('a[href="#/search"]');
  await element("#workspaceQuery");
  await fetch("/__offline__", { method: "POST" });
  const readBefore = await proxyCount();
  for (const [query, label] of [[project, "项目"], ["提纲", "资料标题"], ["关键词", "资料正文"]]) {
    await fill("#workspaceQuery", query);
    await until(() => ui.contentDocument.querySelector(".workspace-result[data-kind=document] mark")?.textContent === query, "match " + label);
    await click("#workspaceScope-document");
    await until(() => ui.contentDocument.querySelectorAll(".workspace-result").length === 1, "one document result");
    check(ui.contentDocument.querySelector(".workspace-result").textContent.includes(label + " ·"), "match field label");
  }
  ui.style.width = "390px";
  ui.style.height = "844px";
  await click(".result-toggle");
  check((await element(".result-full .clip-text")).textContent === revised &&
    ui.contentDocument.documentElement.scrollWidth <= ui.contentWindow.innerWidth, "narrow read-only full document");
  check(await proxyCount() === readBefore, "offline search made a gateway request");
  passed.push("project name, title and body search; exact updated text in the 390×844 reader; mixed project exported in order");

  ui.style.width = "1280px";
  ui.contentWindow.location.hash = book;
  await until(() => cards().length === 1, "return directly to notebook");
  // Use one project for both boundaries; full-size edits replace their own previous size.
  const limitProject = "容量测试";
  const full = "字".repeat(20000);
  for (let i = 0; i < 10; i++) {
    await newMaterial(limitProject, "长文" + i, full);
    await until(() => ui.contentDocument.querySelector(".notebook-page h1")?.textContent === limitProject && cards().length === i + 1, "accepted long document " + i);
  }
  await newMaterial(limitProject, "多一字", "超");
  check((await element(".modal [role=alert]")).textContent.includes("200,000") && cards().length === 10, "aggregate limit enforced");
  await click(".modal " + action("modal-close"));
  await click(action("edit-document"));
  await fill("#documentBody", full.slice(0, -10));
  await click(submit);
  await until(() => !ui.contentDocument.querySelector(".modal"), "freed ten units");
  for (let i = 0; i < 10; i++) {
    await newMaterial(limitProject, "短文" + i, "字");
    await until(() => cards().length === 11 + i, "accepted short document " + i);
  }
  await click(action("edit-document"));
  await fill("#documentBody", "短");
  await click(submit);
  await until(() => !ui.contentDocument.querySelector(".modal"), "edit allowed at count limit");
  await openBook(project);
  await click(action("edit-document"));
  await fill("#clipProject", limitProject);
  await click(submit);
  check((await element(".modal [role=alert]")).textContent.includes("20 篇") && cards()[0].querySelector(".clip-text").textContent === revised,
    "failed move kept source intact");
  await click(".modal " + action("modal-close"));
  await openBook(limitProject);
  check(cards().length === 20 && !cards().some(el => el.querySelector("h2").textContent === title), "failed move kept destination intact");
  passed.push("20,000 per document, 200,000 per project and 20-document limits; full project editable and failed move changes neither project");

  await openBook(project);
  await click(action("edit-document"));
  await fill("#documentBody", "未保存的私有输入");
  const other = document.createElement("iframe");
  other.src = "/" + book;
  document.body.append(other);
  await element(action("new-document"), other);
  check(!other.contentDocument.querySelector(".document-card") && other.contentWindow.location.hash === "#/notebooks", "deep link isolated across documents");
  await fetch("/__online__", { method: "POST" });
  await fetch("/__account_b__", { method: "POST" });
  await click('a[href="#/settings"]', other);
  await click(action("edit-connection"), other);
  await fill("#formKey", "mock-account-b", other);
  await click("form[data-form=connection] [type=submit]", other);
  await until(() => ui.contentDocument.querySelector(".notebook-page .empty-state")?.textContent.includes("已锁定"), "old account locked");
  check(!ui.contentDocument.querySelector(".modal, .document-card, [data-act=new-document], [data-act=export-notebook]") &&
    !ui.contentDocument.body.textContent.includes("未保存的私有输入"), "previous editor and actions cleared");
  await click('a[href="#/notebooks"]', other);
  await element(action("new-document"), other);
  check(!other.contentDocument.querySelector(".group-row[href^='#/notebooks/']"), "fresh account has empty shelf");
  await click(action("new-document"), other);
  await fill("#clipProject", project, other);
  await fill("#documentTitle", title, other);
  await fill("#documentBody", "乙账号资料", other);
  await click(submit, other);
  await until(() => other.contentDocument.querySelector(".document-card .clip-text")?.textContent === "乙账号资料", "new account can author");
  const previous = other.contentDocument;
  other.contentWindow.location.reload();
  await until(() => other.contentDocument !== previous && other.contentDocument.querySelector(".notebook-page .empty-state"), "reload clears account B");
  other.remove();
  localStorage.removeItem("hermes.connectionMode");
  const beforeRelay = await proxyCount();
  ui.src = "/__relay__" + book;
  await until(() => ui.contentDocument.querySelector(".notebook-page .empty-state")?.textContent.includes("工作台中继未提供"), "default relay locked");
  check(!ui.contentDocument.querySelector(".document-card, [data-act=new-document], [data-act=export-notebook]") && await proxyCount() === beforeRelay,
    "default relay exposed local actions or requested identity");
  passed.push("same-address account switch dismissed an open unsaved editor, deep links and reload isolated contents, anonymous relay locked locally");
  return { passed, body: revised, clip: clip.text, sourceTitle };
}

documentTest().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
