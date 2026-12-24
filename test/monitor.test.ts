import { test } from "node:test";
import assert from "node:assert/strict";
import { Cusum, feed, wilsonLowerBound } from "../src/05-drift-monitor/monitor.js";

test("more evidence earns a higher bound", () => {
  assert.equal(wilsonLowerBound(0, 0), 0);
  assert.ok(wilsonLowerBound(10, 10) < wilsonLowerBound(200, 200));
});

test("alarms on a run of failures, not on one", () => {
  const d = new Cusum();
  assert.equal(feed(d, "automation"), false);
  assert.equal(feed(d, "automation"), false);
  assert.equal(feed(d, "automation"), false);
  assert.equal(feed(d, "automation"), true);
});

test("outages and bad input do not count as drift", () => {
  const d = new Cusum();
  for (let i = 0; i < 100; i++) assert.equal(feed(d, "system") || feed(d, "bad_input"), false);
});

test("validates rates", () => assert.throws(() => new Cusum(0.8, 0.9), RangeError));
