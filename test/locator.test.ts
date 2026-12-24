import { test } from "node:test";
import assert from "node:assert/strict";
import { locate, similarity, type UIElement } from "../src/04-healing-locator/locator.js";
import { locatorBench } from "../bench/scenarios.js";

const el = (label: string, id: string, y: number): UIElement =>
  ({ role: "edit", name: label, automationId: id, label, path: ["w", "f"], x: 0, y });

test("edit-distance similarity", () => {
  assert.equal(similarity("Phone", "phone"), 1);
  assert.equal(similarity("abc", "xyz"), 0);
});

test("survives a new ID, new label text and new position", () => {
  const out = locate(el("Member ID", "a", 0), [el("Phone", "x", 0), el("Member ID:", "b", 90)]);
  assert.ok(out.status === "found" && out.element.automationId === "b");
});

test("abstains on two identical candidates", () => {
  assert.equal(locate(el("Phone", "a", 0), [el("Phone", "b", 10), el("Phone", "c", 10)]).status, "abstain");
});

test("abstains on an empty screen", () => assert.equal(locate(el("Phone", "a", 0), []).status, "abstain"));

test("makes fewer wrong clicks than both baselines", () => {
  const b = locatorBench(500);
  assert.ok(b.healing.wrong < b.coordinates.wrong && b.healing.wrong <= b.exactId.wrong);
});
