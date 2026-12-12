"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare, span } = require("../web/backup-review.js");

const doc = (fields = {}) => Object.freeze({ kind: "document", title: "手记", content: "一段正文", savedAt: 1000, ...fields });
const clip = (fields = {}) => doc({ kind: "clip", role: "作者", note: "笔记", ...fields });
const statuses = rows => rows.map(row => row.status);

test("identical duplicates cancel one for one before time-only matching", () => {
  const a = Object.freeze([doc(), doc({savedAt: 2000}), doc()]);
  const b = Object.freeze([doc({savedAt: 2000}), doc({savedAt: 3000})]);
  const result = compare(a, b);
  assert.deepEqual(statuses(result), ["left", "time", "same"]);
  assert.equal(result[2].left[0].savedAt, 2000);
  assert.deepEqual(statuses(compare(b, a)), ["right", "time", "same"]);
  assert.deepEqual(statuses(compare(a, [doc()])), ["left", "left", "same"]);
  assert.deepEqual(statuses(compare([], [])), []);
});

test("the same copies stay paired when switching sides", () => {
  const a = [doc({savedAt: 1}), doc({savedAt: 2})];
  const b = [doc({savedAt: 3}), doc({savedAt: 2, content: "改写"})];
  for (const [left, right] of [[a, b], [b, a]]) {
    const rows = compare(left, right);
    assert.deepEqual(statuses(rows), ["different", "time"]);
    assert.equal(rows[0].left[0].savedAt, 2);
    assert.equal(rows[0].right[0].savedAt, 2);
  }
});

test("one matching field plus creation time can suggest revisions, not assert identity", () => {
  assert.deepEqual(statuses(compare([doc()], [doc({title: "改名"})])), ["different"]);
  assert.deepEqual(statuses(compare([clip()], [clip({note: ""})])), ["different"]);
  assert.deepEqual(statuses(compare([doc()], [doc({content: "\n一段正文\n"})])), ["different"]);
  assert.deepEqual(statuses(compare([doc()], [doc({title: "无关", content: "另一段"})])), ["left", "right"]);
  assert.deepEqual(statuses(compare([clip()], [doc()])), ["left", "right"]);
  assert.deepEqual(statuses(compare([clip()], [clip({role: "编辑"})])), ["left", "right"]);
});

test("same title without unique supporting evidence remains a group", () => {
  const a = [clip(), clip({content:"A"})], b = [clip({content:"B"})];
  const [group] = compare(a, b);
  assert.equal(group.status, "ambiguous");
  assert.deepEqual(group.left, a);
  assert.deepEqual(group.right, b);
  assert.deepEqual(statuses(compare(b, a)), ["ambiguous"]);
  assert.deepEqual(statuses(compare([doc()], [doc({savedAt: 99, content: "不同"})])), ["ambiguous"]);
});

test("competing name and body candidates are never silently paired", () => {
  const a = [doc()], b = [doc({content: "另一段"}), doc({title: "另一份"})];
  assert.deepEqual(statuses(compare(a, b)), ["ambiguous", "right"]);
  assert.deepEqual(statuses(compare(b, a)), ["ambiguous", "left"]);
});

test("all occurrences survive mixed 200-item snapshots in both directions", () => {
  const make = offset => Array.from({length: 200}, (_, i) => clip({
    title: String(i % 4), savedAt: i % 3, content: String((i + offset) % 13), note: String(i % 7)
  }));
  const a = make(0), b = make(4);
  const forward = compare(a, b), back = compare(b, a);
  for (const [side, input] of [["left", a], ["right", b]]) {
    const items = forward.flatMap(row => row[side]);
    assert.equal(items.length, 200);
    assert.deepEqual(new Set(items), new Set(input));
  }
  assert.deepEqual(forward.map(r => r.status).sort(), back.map(r =>
    ({left: "right", right: "left"}[r.status] || r.status)).sort());
});

test("highlight spans respect Unicode, added text, empty notes and terminal newlines", () => {
  assert.deepEqual(span("甲🎯乙", "甲🎨乙"), ["甲","🎯","乙"]);
  assert.deepEqual(span("甲乙", "甲一乙"), ["甲","","乙"]);
  assert.deepEqual(span("甲乙\n", "甲乙"), ["甲乙","\n",""]);
  assert.deepEqual(span("", "笔记"), ["","",""]);
  assert.deepEqual(span("甲".repeat(99999) + "乙", "甲".repeat(99999) + "丙")[1], "乙");
});
