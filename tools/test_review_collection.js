"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createCollection } = require("../web/review-collection.js");

const entry = (key, fields = {}, side = "左侧") => Object.freeze({
  key, project: "合成项目", side,
  item: Object.freeze({ kind: "document", title: "走访手记", content: "原文", savedAt: 1000, ...fields })
});
const keys = collection => collection.items().map(row => row.key);

test("empty and cleared collections have no manuscript", () => {
  const c = createCollection();
  assert.equal(c.markdown(), "");
  c.toggle(entry("a"));
  c.clear();
  assert.deepEqual(keys(c), []);
  assert.equal(c.has("a"), false);
  assert.equal(c.markdown({ includeNotes: true }), "");
});

test("identical copies on either side can be toggled and removed independently", () => {
  const c = createCollection();
  c.toggle(entry("a"));
  c.toggle(entry("b"));
  c.toggle(entry("c", {}, "右侧"));
  c.toggle(entry("a"));
  assert.equal(c.has("a"), false);
  assert.equal(c.has("b"), true);
  assert.deepEqual(keys(c), ["b", "c"]);
  c.remove("b");
  c.remove("b");
  assert.deepEqual(keys(c), ["c"]);
});

test("collections and returned item lists are independent", () => {
  const a = createCollection(), b = createCollection();
  a.toggle(entry("x"));
  assert.equal(b.has("x"), false);
  b.toggle(entry("x"));
  a.items().pop();
  assert.deepEqual(keys(a), ["x"]);
  b.clear();
  assert.equal(a.has("x"), true);
});

test("moving a selection updates manuscript order without wrapping or moving unknown keys", () => {
  const c = createCollection();
  for (const key of ["a", "b", "c"]) c.toggle(entry(key, { content: "段落" + key }));
  c.move("a", -1);
  c.move("c", 1);
  c.move("missing", 1);
  assert.deepEqual(keys(c), ["a", "b", "c"]);
  c.move("c", -1);
  c.move("a", 1);
  assert.deepEqual(keys(c), ["c", "a", "b"]);
  assert.deepEqual(c.markdown().match(/段落[abc]/g), ["段落c", "段落a", "段落b"]);
});

test("the manuscript preserves mixed line endings, embedded fences and trailing whitespace", () => {
  const c = createCollection();
  const content = "\r\n段首📝\n````\r\n<em>字面文本</em>\n````\n末行  \n";
  c.toggle(entry("literal", { content }));
  assert.ok(c.markdown().includes(content));
});

test("notes require opt-in each time and internal identifiers never enter the manuscript", () => {
  const c = createCollection();
  const clip = entry("internal-entry", {
    kind: "clip", role: "访谈者", note: "仅供核实的笔记",
    sessionId: "internal-session", messageId: "internal-message", id: "internal-id"
  }, "右侧");
  c.toggle(clip);
  const plain = c.markdown();
  const annotated = c.markdown({ includeNotes: true });
  assert.ok(plain.includes(clip.item.content));
  assert.ok(!plain.includes(clip.item.note));
  assert.ok(annotated.includes(clip.item.note));
  assert.doesNotMatch(plain + annotated, /internal-/);
  assert.equal(c.markdown({ includeNotes: false }), plain);
  assert.equal(c.markdown(), plain);
});
