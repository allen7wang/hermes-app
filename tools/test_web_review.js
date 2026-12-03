/* A blank browser profile and a static project. Use the controls present at each user entry. */
"use strict";

async function selectReview(selector, value) {
  const control = await element(selector);
  control.value = value;
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

async function reviewTest() {
  const doc = () => ui.contentDocument;
  const text = selector => doc().querySelector(selector).textContent;
  const nodes = selector => [...doc().querySelectorAll(selector)];
  const storage = () => JSON.stringify([Object.entries(ui.contentWindow.localStorage), Object.entries(ui.contentWindow.sessionStorage)]);
  const original = storage();
  await fetch("/__offline__", { method: "POST" });
  const initialCalls = await proxyCount();
  await click("[data-open-review]");
  await element("#reviewDemo[open]");
  check(text(".review-heading").includes("合成数据") && !nodes("#reviewDemo input[type=password]").length, "fictional data labelled at entry");
  check(nodes("#refText article").length === 2 && text("#refText").includes("<静音区>"), "two exact baseline references");
  const bodies = nodes("#refText article p").map(p => p.textContent);
  check(text("#refCount").includes(bodies.reduce((n, body) => n + Array.from(body).length, 0) + " 字符"), "source text count");
  await click('[data-ref="interview"]');
  check(!text("#refText").includes("<静音区>"), "excluded text removed from preview");
  await selectReview("#reviewSession", "map");
  check(nodes("#refText article").length === 1 && text("#refText").includes("虚线"), "separate map context");
  await selectReview("#reviewSession", "visit");
  check(nodes("#refText article").length === 1 && !doc().querySelector('[data-ref="interview"]').checked, "trial retained only in its original session");
  await click("#restoreRefs");
  check(nodes("#refText article").length === 2 && doc().querySelector('[data-ref="interview"]').checked, "baseline restored");
  await selectReview("#reviewSession", "next");
  check(text("#refCount").includes("已选 0") && text("#refText").includes("为空"), "empty context explained");
  passed.push("unconfigured entry, source provenance and literal text, per-session what-if selection, body count and restore");

  await click('[data-view="events"]');
  check(nodes("#reviewPanel details").length === 4 && text("[data-status=finished]").includes("2"), "all event counts");
  await click('[data-status="pending"]');
  check(nodes("#reviewPanel details").length === 1 && text("#reviewPanel summary").includes("核对入口标注"), "pending sample");
  await click("#reviewPanel summary");
  check(nodes("#reviewPanel details[open] li").length === 2 && text("#reviewPanel details[open]").includes("两个写法"), "reason in event timeline");
  await click('[data-status="failed"]');
  await click("#reviewPanel summary");
  check(text("#reviewPanel details[open]").includes("缺少附图 B"), "failure reason");
  await click('[data-round-files="scan"]');
  check((await element("#reviewRound")).value === "scan" && text("#manifestSummary").includes("未知"), "event links to unrecorded manifest");
  passed.push("event status totals, filtered rounds, ordered timeline, missing-input reason and linked manifest");

  await selectReview("#reviewRound", "outline");
  check(text("#manifestSummary").includes("0 个") && !text("#manifestSummary").includes("未知"), "explicitly empty manifest");
  await selectReview("#reviewRound", "legend");
  check(text("#manifestSummary").includes("3 / 3"), "full manifest");
  const details = nodes("#manifestList details");
  details[1].querySelector("summary").click();
  check(details[1].innerText.includes("无旧正文") && details[1].innerText.includes("<安静>"), "literal added text");
  details[0].querySelector("summary").click();
  check(details[0].innerText.includes("虚线表示路线。") && details[0].innerText.includes("虚线表示待核对路线。"), "before and after excerpts");
  await selectReview("#reviewKind", "removed");
  check(text("#manifestList").includes("草稿/旧索引.md") && text("#manifestList").includes("仅提供路径") && !nodes("#manifestList details").length, "path only");
  await fill("#reviewQuery", "导览");
  check(text("#manifestSummary").includes("0 / 3") && text("#manifestList").includes("没有符合"), "type and path combine");
  await selectReview("#reviewKind", "all");
  check(text("#manifestSummary").includes("2 / 3"), "active path search");
  ui.style.width = "390px";
  ui.style.height = "844px";
  await click('[data-view="events"]');
  await click('[data-status="finished"]');
  await click("#reviewPanel summary");
  await click('[data-round-files="legend"]');
  check(text("#manifestSummary").includes("3 / 3") && doc().activeElement.id === "reviewRound", "correct round, reset filters and focus");
  const dialog = await element("#reviewDemo");
  check(dialog.scrollWidth <= dialog.clientWidth && dialog.getBoundingClientRect().right <= ui.contentWindow.innerWidth, "390px manifest fits");
  await click("#reviewDemo form button");
  await until(() => !dialog.open && !text("#reviewPanel"), "dialog closed and reset");
  await click("[data-open-review]");
  check(nodes("#refText article").length === 2 && doc().querySelector("#reviewSession").value === "visit", "new visit starts at snapshot baseline");
  await click("#reviewDemo form button");
  check(await proxyCount() === initialCalls && storage() === original, "demo requested gateway or wrote browser storage");
  passed.push("three path kinds, literal before/after, missing snapshot vs empty vs unmatched, 390px, focus and reset; no gateway calls or storage changes");

  // The existing home may read its synthetic relay on entry. Only the review is new.
  ui.src = "/__relay__#/";
  await element(".shortcut[data-open-review]");
  await click(".shortcut[data-open-review]");
  await element("#reviewDemo[open]");
  check(text("#reviewHeading") === "阅读空间调研", "configured home opens same fixture");
  await click("#reviewDemo form button");
  await click('a[href="#/notebooks"]');
  await until(() => doc().querySelector(".notebook-page .empty-state")?.textContent.includes("已锁定"), "real notebook on anonymous relay stays locked");
  passed.push("workbench shortcut opens the same synthetic review; default relay notebook stays locked");
  return { passed };
}

reviewTest().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
