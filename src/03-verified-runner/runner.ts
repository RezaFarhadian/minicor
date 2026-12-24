/** The four failure categories in Minicor's public docs. */
export type Category = "automation" | "bad_input" | "system" | "external";

export class StepError extends Error {
  constructor(readonly category: Category, message: string) { super(message); }
}

export type Check = "done" | "not_done" | "unknown";

export interface Step<C> {
  name: string;
  act: (ctx: C) => Promise<void>;
  /** Read-only: does the screen show the intended effect? */
  verify: (ctx: C) => Promise<Check>;
  irreversible?: boolean; // submit, sign, pay
}

export type RunResult =
  | { status: "succeeded"; attempts: number }
  | { status: "stopped"; at: number; step: string; category: Category; needsHuman: boolean; reason: string; attempts: number };

export interface RunOptions {
  maxAttempts?: number;
  startAt?: number; // resume from a checkpoint
  sleep?: (ms: number) => Promise<void>;
}

export async function runSteps<C>(steps: Step<C>[], ctx: C, o: RunOptions = {}): Promise<RunResult> {
  const max = o.maxAttempts ?? 3;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let attempts = 0;

  for (let at = o.startAt ?? 0; at < steps.length; at++) {
    const step = steps[at]!;
    const stop = (category: Category, needsHuman: boolean, reason: string): RunResult =>
      ({ status: "stopped", at, step: step.name, category, needsHuman, reason, attempts });
    const check = () => step.verify(ctx).catch((): Check => "unknown");

    // An irreversible step may already have happened (resume, replayed request).
    if (step.irreversible) {
      const before = await check();
      if (before === "done") continue;
      if (before === "unknown") return stop("automation", true, "cannot confirm it has not already happened");
    }

    for (let attempt = 1; ; attempt++) {
      attempts++;
      let error: StepError | undefined;
      try {
        await step.act(ctx);
      } catch (e) {
        error = e instanceof StepError ? e : new StepError("automation", String(e));
      }
      const after = await check();
      if (after === "done") break; // trust the screen, not the return value

      const category = error?.category ?? "automation";
      const reason = error?.message ?? "screen does not show the expected effect";
      if (category === "bad_input" || category === "external") return stop(category, category === "external", reason);
      if (step.irreversible && after === "unknown") return stop(category, true, reason);
      if (attempt >= max) return stop(category, category === "automation", reason);
      if (category === "system") await sleep(1000 * 2 ** (attempt - 1));

      // Re-check after backoff: a slow app may have finished, and repeating would duplicate.
      const again = await check();
      if (again === "done") break;
      if (step.irreversible && again === "unknown") return stop(category, true, reason);
    }
  }
  return { status: "succeeded", attempts };
}
