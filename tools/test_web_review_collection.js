"use strict";

const one = selector => ui.contentDocument.querySelector(selector);
const all = selector => [...ui.contentDocument.querySelectorAll(selector)];
const act = name => '[data-act="' + name + '"]';
const preview = () => one("#collectionPreview").textContent;
const openList = () => click("#inspectCollection");
const collect = "[data-collect]";
const row = ".collection-row";

async function select(id, value) {
  const el = await element(id);
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function testCollection() {
  const original = await proxyCount();
  await click(act("sample-backup"));
  check(one("#inspectCollection").disabled, "empty selection");
  await select("#inspectStatus", "same");
  await click(".inspect-side:first-child " + collect);
  check(all(collect)[1].getAttribute("aria-pressed") === "false", "same text on opposite side is independent");
  await click(".inspect-side:last-child " + collect);
  await select("#inspectSource", "1");
  await select("#inspectTarget", "0");
  await select("#inspectStatus", "same");
  check(all(collect).every(b => b.getAttribute("aria-pressed") === "true"), "reversed pair retains selections");
  await openList();
  check(all(row).length === 2 && (preview().match(/虚线代表/g) || []).length === 2, "both copies kept");
  await click("[data-remove]");
  await click("[data-remove]");
  check(!preview() && one("#collectionDownload").disabled, "empty queue cannot save");
  one("#backupReview").dispatchEvent(new Event("cancel", {cancelable:true}));
  check(one("#collectionPanel").hidden && one("#inspectCollection").disabled, "cancel returns to existing comparison");
  await click(collect);
  await click("#inspectClose");
  check(await proxyCount() === original, "sample does not call the gateway");
  passed.push("setup sample, identical side-by-side copies, reverse comparison, empty state, cancel");
  await fill("#formURL",gateway);
  await fill("#formKey","mock-key");
  await click("form[data-form=connection] [type=submit]");
  await click(".shortcut" + act("sample-backup"));
  check(one("#inspectCollection").disabled, "new window is independent");
  await click("#inspectClose");
  await click('a[href="#/notebooks"]');
  await click(act("new-document"));
  await fill("#clipProject", "合成项目");
  await fill("#documentTitle", "同名");
  await fill("#documentBody", "本页手记");
  await click('form[data-form=document-editor] [type=submit]');
  await element(".document-card");
  await click('.notebook-page a[href="#/notebooks"]');
  await click(act("import-project"));
  await fetch("/__offline__", { method:"POST" });
  const before = await proxyCount();
  const snapshot = () => JSON.stringify([Object.entries(ui.contentWindow.localStorage),Object.entries(ui.contentWindow.sessionStorage)]);
  const stored = snapshot();
  const content = "\r\n<em>原文</em>\n````\n🌿  \n";
  const clip = {kind:"clip", role:"合成作者", title:"资料 [一]", content, note:"仅供核对", savedAt:6};
  const items = [
    {kind:"document",title:"同名",content:"不该导出的第一份",savedAt:4},
    {kind:"document",title:"同名",content:"备份中的第二份",savedAt:5},
    clip, {...clip}
  ];
  const data = JSON.stringify({format:"hermes-workspace-project",version:1,project:"合成项目",items});
  const input = await element('[data-file="project-backup"]');
  const win=ui.contentWindow, files=new win.DataTransfer();
  files.items.add(new win.File([data],"synthetic.json",{type:"application/json"}));
  input.files=files.files;
  input.dispatchEvent(new win.Event("change",{bubbles:true}));
  await element(act("inspect-backup"));
  await fill("#backupProjectName","独立副本");
  await click(act("inspect-backup"));
  await select("#inspectTarget","0");
  check(all(collect).length === 3, "ambiguous group keeps all occurrences");
  await click(".inspect-side:first-child article:nth-of-type(2) " + collect);
  await click(".inspect-side:last-child " + collect);
  await select("#inspectKind","clip");
  await click('[data-inspect-row="1"]');
  await click(collect);
  await fill("#inspectQuery","无匹配词");
  check(!one(collect), "filter hides all selections");
  await openList();
  check(all(row).length===3 && preview().includes("本页手记") && preview().includes("备份中的第二份"),"selection survives filter");
  check(!preview().includes("不该导出") && !preview().includes("仅供核对"), "no other copy or note by default");
  check(preview().includes(content) && !one("#collectionPreview em"), "literal payload and line endings");
  check(preview().includes("项目备份 · 第 4 份") && preview().includes("本页项目 · 第 1 份"),"stable origin for duplicate titles");
  check(one('[data-move="-1"]').disabled && all('[data-move="1"]').at(-1).disabled,"order boundaries");
  await click(row + ':nth-child(3) [data-move="-1"]');
  await click(row + ':nth-child(2) [data-move="-1"]');
  check(preview().indexOf(content) < preview().indexOf("备份中的第二份"),"order follows selected row");
  await click("#collectionNotes");
  check(preview().includes("仅供核对"),"include note by choice");
  await openList();
  check(one("#inspectQuery").value==="无匹配词", "return retained filters");
  await openList();
  check(!preview().includes("仅供核对"), "return requires a new notes opt-in");
  ui.style.width="390px";ui.style.height="844px";
  const dialog=one("#backupReview");
  check(dialog.scrollWidth<=dialog.clientWidth && one("#collectionPreview").scrollWidth<=one("#collectionPreview").clientWidth,"narrow reader");
  const reviewed=preview();
  await click("#collectionDownload");
  await click("#inspectClose");
  check(one("#backupProjectName").value==="独立副本" && stored===snapshot(),"restore form and storage unchanged");
  await click(act("inspect-backup"));
  check(one("#inspectCollection").disabled,"previous preview cleared");
  await click(collect);
  await openList();
  check(await proxyCount()===before,"no offline gateway reads");
  passed.push("same-name and repeated materials, cross-filter order, literal preview, opt-in notes, narrow layout and independent restore form");
  const other=document.createElement("iframe");
  other.src="/#/notebooks";
  document.body.append(other);
  await element(".notebook-page",other);
  await click('a[href="#/settings"]',other);
  await click(act("edit-connection"),other);
  await fill("#formKey","mock-account-b",other);
  await click("form[data-form=connection] [type=submit]",other);
  await until(()=>!one("#backupReview") && one(".notebook-page .empty-state")?.textContent.includes("已锁定"),"account change clears collection");
  check(!ui.contentDocument.body.textContent.includes("备份中的第二份"),"no remaining preview text");
  other.remove();
  passed.push("same-address account change clears the open manuscript");
  return {passed,preview:reviewed};
}
testCollection().catch(e=>({error:e.stack||String(e)})).then(result=>
  fetch("/__result__",{ method:"POST",body:JSON.stringify(result) }));
