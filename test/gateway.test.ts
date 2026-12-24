import { test } from "node:test";
import assert from "node:assert/strict";
import { IdempotentGateway, NothingWritten, canonical, type Options } from "../src/01-idempotent-gateway/gateway.js";

const make = (o: Partial<Options<string>>) =>
  new IdempotentGateway<string>({ run: async () => "ok", probe: async () => ({ state: "cannot_tell" }), ...o });
const req = { jobId: "book", body: { a: 1, b: 2 } };

test("hash ignores key order", () => assert.equal(canonical({ a: 1, b: 2 }), canonical({ b: 2, a: 1 })));

test("concurrent duplicates run once", async () => {
  let runs = 0;
  const gw = make({ run: async () => { runs++; return "ok"; } });
  await Promise.all([gw.call(req), gw.call(req), gw.call(req)]);
  assert.equal(runs, 1);
});

test("same key with a different body is rejected", async () => {
  const gw = make({});
  await gw.call({ ...req, idempotencyKey: "k" });
  assert.equal((await gw.call({ jobId: "book", body: {}, idempotencyKey: "k" })).status, "key_conflict");
});

test("ambiguous failure is never blindly re-run", async () => {
  let runs = 0;
  const gw = make({ run: async () => { runs++; throw new Error("dropped"); } });
  await gw.call(req);
  assert.equal((await gw.call(req)).status, "needs_review");
  assert.equal(runs, 1);
});

test("probe saying not_written allows one re-run", async () => {
  let runs = 0;
  const gw = make({
    run: async () => { if (++runs === 1) throw new Error("x"); return "ok"; },
    probe: async () => ({ state: "not_written" }),
  });
  await gw.call(req);
  const [a, b] = await Promise.all([gw.call(req), gw.call(req)]);
  assert.equal(a.status, "succeeded");
  assert.equal(b.status, "succeeded");
  assert.equal(runs, 2);
});

test("NothingWritten is safe to retry", async () => {
  let runs = 0;
  const gw = make({ run: async () => { if (++runs === 1) throw new NothingWritten("app down"); return "ok"; } });
  assert.equal((await gw.call(req)).status, "failed");
  assert.equal((await gw.call(req)).status, "succeeded");
});

test("timeout does not start a second run", async () => {
  let runs = 0;
  let finish!: (v: string) => void;
  const gw = make({ timeoutMs: 5, run: () => { runs++; return new Promise<string>((r) => (finish = r)); } });
  assert.equal((await gw.call(req)).status, "in_progress");
  assert.equal((await gw.call(req)).status, "in_progress");
  finish("late");
  await new Promise((r) => setImmediate(r)); // let the run settle
  assert.deepEqual(await gw.call(req), { status: "succeeded", result: "late", replayed: true });
  assert.equal(runs, 1);
});
