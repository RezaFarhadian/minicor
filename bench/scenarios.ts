import { IdempotentGateway } from "../src/01-idempotent-gateway/gateway.js";
import { schedule, stats, type Job } from "../src/02-desktop-scheduler/scheduler.js";
import { runSteps, type Step } from "../src/03-verified-runner/runner.js";
import { locate, type UIElement } from "../src/04-healing-locator/locator.js";
import { Cusum, Window, type Detector } from "../src/05-drift-monitor/monitor.js";
import { rng } from "../src/shared/rng.js";

/** 1,000 writes; 20% lose their response after writing, and the client retries. */
export async function gatewayBench() {
  const r = rng(1);
  const rows = new Map<number, number>();
  let naive = 0;
  const lost = new Set<number>();
  const gw = new IdempotentGateway<string>({
    run: async ({ body }) => {
      const { id } = body as { id: number };
      rows.set(id, (rows.get(id) ?? 0) + 1);
      if (lost.delete(id)) throw new Error("connection dropped after save");
      return "ok";
    },
    probe: async ({ body }) =>
      rows.has((body as { id: number }).id) ? { state: "written", result: "ok" } : { state: "not_written" },
  });
  const n = 1000;
  for (let id = 0; id < n; id++) {
    const drop = r() < 0.2;
    if (drop) lost.add(id);
    naive += drop ? 2 : 1;
    let out = await gw.call({ jobId: "book", body: { id } });
    if (out.status !== "succeeded") out = await gw.call({ jobId: "book", body: { id } });
    if (out.status !== "succeeded") throw new Error("unexpected");
  }
  const writes = [...rows.values()].reduce((a, b) => a + b, 0);
  return { requests: n, naiveDuplicates: naive - n, gatewayDuplicates: writes - n };
}

/** 500 jobs, 8 desktops, 12 logins (skewed use), 80 records. */
export function schedulerBench() {
  const r = rng(2);
  const jobs: Job[] = Array.from({ length: 500 }, (_, i) => ({
    id: `j${i}`,
    arrival: i * 5,
    duration: 30 + Math.floor(r() * 90),
    account: `a${Math.floor(r() ** 1.3 * 12)}`,
    record: `r${Math.floor(r() * 80)}`,
  }));
  return {
    fifo: stats(schedule(jobs, 8, "global-fifo"), 8),
    aware: stats(schedule(jobs, 8, "conflict-aware"), 8),
  };
}

/** 20-step workflow, 5% of clicks miss, 10,000 runs. Assumes checks are accurate. */
export async function runnerBench() {
  const run = async (maxAttempts: number) => {
    const r = rng(3);
    let ok = 0;
    for (let i = 0; i < 10_000; i++) {
      const state = new Set<number>();
      const steps: Step<Set<number>>[] = Array.from({ length: 20 }, (_, k) => ({
        name: `s${k}`,
        act: async (s) => { if (r() >= 0.05) s.add(k); },
        verify: async (s) => (s.has(k) ? "done" : "not_done"),
      }));
      if ((await runSteps(steps, state, { maxAttempts })).status === "succeeded") ok++;
    }
    return ok / 10_000;
  };
  return { noRetry: await run(1), oneRetry: await run(2), twoRetries: await run(3) };
}

/** Synthetic forms after an app update: renamed, re-ID'd, shifted, or removed fields. */
export function locatorBench(trials = 2000, seed = 40) {
  // Threshold was tuned on seed 4; the default seed 40 is held out.
  const r = rng(seed);
  const captions = ["First name", "Last name", "Date of birth", "Phone", "Email", "Insurer", "Member ID", "Address", "City", "Zip code"];
  const tally = () => ({ correct: 0, wrong: 0, abstain: 0 });
  const out = { coordinates: tally(), exactId: tally(), healing: tally() };
  for (let t = 0; t < trials; t++) {
    const form: UIElement[] = captions.map((c, i) => ({
      role: "edit", name: `${c} field`, automationId: `txt${i}`, label: c,
      path: ["window", "patient", "form"], x: 100, y: 80 + i * 40,
    }));
    const target = Math.floor(r() * form.length);
    const want = form[target]!;
    const shift = r() < 0.5 ? 40 : 0; // a banner pushes rows down
    const newIds = r() < 0.5; // framework regenerates IDs
    const reword = r() < 0.4;
    const removed = r() < 0.1;
    let truth: UIElement | undefined;
    const screen = form.flatMap((e, i) => {
      if (i === target && removed) return [];
      const next = {
        ...e, y: e.y + shift,
        automationId: newIds ? `ctl${Math.floor(r() * 1e6)}` : e.automationId,
        label: reword ? `${e.label}:` : e.label,
        name: reword ? e.name.replace(" field", " input") : e.name,
      };
      if (i === target) truth = next;
      return [next];
    });
    const count = (k: keyof typeof out, got: UIElement | undefined) => {
      if (!got) out[k].abstain++;
      else if (got === truth) out[k].correct++;
      else out[k].wrong++;
    };
    count("coordinates", screen.find((e) => e.x === want.x && e.y === want.y));
    count("exactId", screen.find((e) => e.automationId === want.automationId));
    const found = locate(want, screen);
    count("healing", found.status === "found" ? found.element : undefined);
  }
  return { trials, ...out };
}

/** Success rate falls 97% -> 80%. How fast is it noticed, and how often do healthy jobs alarm? */
export function driftBench(trials = 2000) {
  const measure = (make: () => Detector) => {
    const r = rng(5);
    const delays: number[] = [];
    let falseAlarms = 0;
    for (let t = 0; t < trials; t++) {
      const d = make();
      for (let i = 0; i < 500; i++) if (d.observe(r() < 0.97)) { falseAlarms++; break; }
      const e = make();
      for (let i = 0; i < 200; i++) e.observe(true); // healthy history
      let n = 1;
      while (!e.observe(r() < 0.8) && n < 1000) n++;
      delays.push(n);
    }
    delays.sort((a, b) => a - b);
    return { medianDelay: delays[Math.floor(trials / 2)]!, falseAlarmRate: falseAlarms / trials };
  };
  return { window: measure(() => new Window()), cusum: measure(() => new Cusum()) };
}
