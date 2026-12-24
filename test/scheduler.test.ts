import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, type Job, type Placement } from "../src/02-desktop-scheduler/scheduler.js";
import { rng } from "../src/shared/rng.js";

const job = (id: string, arrival: number, account: string, record: string, duration = 10): Job =>
  ({ id, arrival, account, record, duration });

function assertExclusive(ps: Placement[]) {
  for (const a of ps) for (const b of ps) {
    if (a === b || a.end <= b.start || b.end <= a.start) continue;
    assert.ok(a.desktop !== b.desktop && a.job.account !== b.job.account && a.job.record !== b.job.record);
  }
}

test("never double-books desktop, login or record (randomised)", () => {
  for (let seed = 0; seed < 50; seed++) {
    const r = rng(seed);
    const jobs = Array.from({ length: 60 }, (_, i) =>
      job(`${i}`, Math.floor(r() * 100), `a${Math.floor(r() * 4)}`, `r${Math.floor(r() * 10)}`, 1 + Math.floor(r() * 20)));
    const placed = schedule(jobs, 3, "conflict-aware");
    assert.equal(placed.length, jobs.length);
    assertExclusive(placed);
  }
});

test("a blocked job does not block unrelated work", () => {
  const jobs = [job("1", 0, "a", "r1"), job("2", 0, "a", "r2"), job("3", 0, "b", "r3")];
  const start = (p: "global-fifo" | "conflict-aware") => schedule(jobs, 2, p).find((x) => x.job.id === "3")!.start;
  assert.equal(start("conflict-aware"), 0);
  assert.equal(start("global-fifo"), 10);
});

test("writes to one record keep arrival order", () => {
  const jobs = [job("hold", 0, "a", "x"), job("first", 1, "a", "chart"), job("second", 2, "b", "chart")];
  const at = new Map(schedule(jobs, 3, "conflict-aware").map((p) => [p.job.id, p.start]));
  assert.ok(at.get("first")! < at.get("second")!);
});

test("rejects zero desktops", () => assert.throws(() => schedule([], 0, "conflict-aware"), RangeError));
