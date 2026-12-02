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
