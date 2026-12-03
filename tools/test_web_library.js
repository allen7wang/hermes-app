"use strict";

async function libraryTest() {
  const find = selector => ui.contentDocument.querySelector(selector);
  const rows = selector => [...ui.contentDocument.querySelectorAll(selector)];
  const source = "#sourceList > article";
  const outline = ".library-outline > article";
  const content = selector => find(selector).textContent;
  const tab = name => click('[data-library-view="' + name + '"]');
  const select = async (selector, value) => {
    const el = await element(selector);
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const storage = () => JSON.stringify([Object.entries(ui.contentWindow.localStorage), Object.entries(ui.contentWindow.sessionStorage)]);
  const before = storage();
  await fetch("/__offline__", { method: "POST" });
  const calls = await proxyCount();
  await click("[data-open-library]");
  check(content("#libraryDemo .review-heading").includes("固定合成数据"), "labelled demo");
  check(rows(source).length === 3 && find("#onlySaved").checked && !find("#withArchive").checked, "active bookmarks by default");
  await fill("#libraryQuery", "理解含义");
  check(rows(source).length === 1 && content(source + " > p").includes("<静音区>"), "note search and literal source body");
  await click(source + " summary");
  check(rows(".library-thread li").length === 3 && content('[aria-current="true"] p') === content(source + " > p"), "full source thread highlights exact message");
  await click('[data-pick="0-1"]');
  check(Boolean(find("details[open]")) && content("#sourceCount").includes("已选 1 条"), "selection preserves opened context");
  await fill("#libraryQuery", "归还台");
  check(content("#sourceCount").includes("筛选外 1 条"), "hidden selection count");
  await click('[data-pick="1-1"]');
  await fill("#libraryQuery", "折页背面");
  check(!rows(source).length, "archive excluded");
  await click("#withArchive");
  check(rows(source).length === 1 && content(source + " > small").includes("归档"), "archived provenance");
  await click('[data-pick="2-1"]');
  await click("#withArchive");
  check(!rows(source).length && content("#sourceCount").includes("筛选外 3 条"), "deliberately selected archive kept in compilation");
  await fill("#libraryQuery", "");
  await click("#onlySaved");
  check(rows(source).length === 5, "all active messages include non-bookmarks");
  passed.push("bookmark, note and archive search; full original conversation at the exact message; filter-independent selection");

  await tab("outline");
  check(rows(outline).length === 3 && content("#libraryPanel [role=status]").includes("3 段对话"), "cross-session compilation");
  check(!content(".library-outline").includes("理解含义") && find('[data-move="up"]').disabled, "notes opt in, first item bounded");
  await click("#outlineNotes");
  check(content(".library-outline").includes("理解含义"), "optional notes visible");
  await click('[data-id="2-1"][data-move="up"]');
  check(rows(outline)[1].textContent.includes("早期纸图") && rows(outline)[1].textContent.includes("归档"), "archived source can be reordered");
  await click('[data-id="0-1"][data-move="remove"]');
  check(rows(outline).length === 2 && rows(outline)[0].textContent.includes("早期纸图") &&
    rows(outline)[1].querySelector('[data-move="down"]').disabled, "removal and ordering bounds");
  await click('[data-jump="sources"]');
  check(!find('[data-pick="0-1"]').checked && find('[data-pick="1-1"]').checked, "library checkboxes match revised compilation");
  passed.push("three-session ordered evidence, optional notes, boundary controls, removal and source-list sync");

  await tab("templates");
  check(content(".library-preview").includes("【主题】") && content("#templateStatus").includes("读者、主题"), "unfilled slots are explicit");
  await select('[data-slot="读者"]', "体验研究员");
  await select('[data-slot="主题"]', "入口标识");
  check(content(".library-preview") === "致体验研究员：\n请围绕入口标识整理观察，并注明每条证据的出处。", "literal variable substitution");
  await click("#templateEvidence");
  const preview = content(".library-preview");
  check(preview.indexOf("早期纸图") < preview.indexOf("借阅流程复核") && preview.includes("旧版纸图把图例排在折页背面。") &&
    !preview.includes("此观察来自已归档") && !preview.includes("东侧入口"), "only selected bodies and provenance in arranged order");
  await select("#writingTemplate", "1");
  check(content(".library-preview").includes("【对象】") && !content(".library-preview").includes("体验研究员"), "fresh interview slots");
  await select('[data-slot="对象"]', "常客");
  await select('[data-slot="场景"]', "纸图阅读");
  check(content(".library-preview").includes("访谈对象：常客\n场景：纸图阅读"), "second pattern");
  ui.style.width = "390px"; ui.style.height = "844px";
  for (const view of ["sources","outline","templates"]) {
    await tab(view);
    const box = find("#libraryDemo");
    check(box.scrollWidth <= box.clientWidth && box.getBoundingClientRect().right <= ui.contentWindow.innerWidth, view + " fits 390px");
  }
  await tab("outline");
  while (find('[data-move="remove"]')) await click('[data-move="remove"]');
  check(content(".library-outline").includes("汇编为空"), "empty outline");
  await tab("templates");
  check(content(".library-preview").includes("证据汇编为空") && !content(".library-preview").includes("折页背面"), "no stale evidence");
  await click("#libraryDemo form button");
  await until(() => !find("#libraryDemo").open && !content("#libraryPanel"), "closed and cleared");
  await click("[data-open-library]");
  check(rows(source).length === 3 && content("#sourceCount").includes("已选 0 条"), "reopen default state");
  await click("#libraryDemo form button");
  check(await proxyCount() === calls && storage() === before, "offline flow with no gateway calls or storage changes");
  passed.push("two writing templates, missing and filled slots, exact ordered evidence without notes, live updates, three narrow views and clean reopen");

  ui.src = "/__relay__#/";
  await click(".shortcut[data-open-library]");
  check(Boolean(await element("#libraryDemo[open]")) && content("#libraryHeading") === "研究写作台", "workbench entry");
  await click("#libraryDemo form button");
  await click('a[href="#/notebooks"]');
  await until(() => find(".notebook-page .empty-state")?.textContent.includes("已锁定"), "default relay lock preserved");
  passed.push("workbench entry and default relay workspace isolation");
  return { passed };
}

libraryTest().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
