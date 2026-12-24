import { test } from "node:test";
import assert from "node:assert/strict";
import { runSteps, StepError, type Check, type Step } from "../src/03-verified-runner/runner.js";

const sleep = async () => {};
function step(over: Partial<Step<null>> & { checks: Check[] }) {
  let acts = 0;
  const s: Step<null> = {
    name: "save",
    act: async () => { acts++; },
    verify: async () => over.checks.shift() ?? "not_done",
    ...over,
  };
  return { s, acts: () => acts };
}

test("a silent miss is caught and retried", async () => {
  const x = step({ checks: ["not_done", "not_done", "done"] });
  assert.deepEqual(await runSteps([x.s], null), { status: "succeeded", attempts: 2 });
});

test("irreversible step already done is skipped", async () => {
  const x = step({ irreversible: true, checks: ["done"] });
  await runSteps([x.s], null);
  assert.equal(x.acts(), 0);
});

test("irreversible step with unknown outcome goes to a human", async () => {
  const x = step({ irreversible: true, checks: ["not_done", "unknown"] });
  const res = await runSteps([x.s], null);
  assert.ok(res.status === "stopped" && res.needsHuman);
  assert.equal(x.acts(), 1);
});

test("bad input is not retried", async () => {
  let acts = 0;
  const x = step({ checks: [], act: async () => { acts++; throw new StepError("bad_input", "bad date"); } });
  const res = await runSteps([x.s], null);
  assert.ok(res.status === "stopped" && res.category === "bad_input");
  assert.equal(acts, 1);
});

test("slow app: no second click if the effect lands during backoff", async () => {
  let acts = 0;
  const x = step({ checks: ["not_done", "done"], act: async () => { acts++; throw new StepError("system", "slow"); } });
  assert.equal((await runSteps([x.s], null, { sleep })).status, "succeeded");
  assert.equal(acts, 1);
});

test("resumes from a checkpoint", async () => {
  const a = step({ checks: [] });
  const b = step({ checks: ["done"] });
  await runSteps([a.s, b.s], null, { startAt: 1 });
  assert.equal(a.acts(), 0);
  assert.equal(b.acts(), 1);
});
