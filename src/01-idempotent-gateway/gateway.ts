import { createHash } from "node:crypto";

/** What a read-only check of the target app says about an earlier write. */
export type Probe = "written" | "not_written" | "cannot_tell";

export type Outcome<T> =
  | { status: "succeeded"; result: T; replayed: boolean }
  | { status: "failed"; error: string } // nothing was written: safe to retry
  | { status: "in_progress" } // still running: do not start another
  | { status: "needs_review" } // may have written: a human decides
  | { status: "key_conflict" };

/** Throw this only when the run is known to have written nothing. */
export class NothingWritten extends Error {}

export interface Request { jobId: string; body: unknown; idempotencyKey?: string }

export interface Options<T> {
  run: (req: Request) => Promise<T>;
  /** Looks for the record in the target app. Returns the result if it can rebuild it. */
  probe: (req: Request) => Promise<{ state: Probe; result?: T }>;
  timeoutMs?: number;
  ttlMs?: number;
  now?: () => number;
}

interface Entry<T> {
  hash: string;
  createdAt: number;
  state: "running" | "succeeded" | "unknown";
  result?: T;
  pending?: Promise<Outcome<T>>;
}

/** Key order must not change the hash. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** In-memory store. In production: a table with a unique constraint on the key. */
export class IdempotentGateway<T> {
  private entries = new Map<string, Entry<T>>();
  constructor(private readonly o: Options<T>) {}

  async call(req: Request): Promise<Outcome<T>> {
    const now = (this.o.now ?? Date.now)();
    const hash = createHash("sha256").update(canonical([req.jobId, req.body])).digest("hex");
    const key = canonical([req.jobId, req.idempotencyKey ?? hash]);
    let e = this.entries.get(key);

    // Only finished successes expire. Running and unknown writes are never forgotten.
    if (e?.state === "succeeded" && now - e.createdAt > (this.o.ttlMs ?? 86_400_000)) e = undefined;

    if (e) {
      if (e.hash !== hash) return { status: "key_conflict" };
      if (e.state === "succeeded") return { status: "succeeded", result: e.result as T, replayed: true };
      if (e.pending) return this.wait(e.pending); // join the live run
      return this.reconcile(key, e, req);
    }
    const entry: Entry<T> = { hash, createdAt: now, state: "running" };
    this.entries.set(key, entry);
    return this.start(entry, () => this.execute(key, entry, req));
  }

  private start(e: Entry<T>, work: () => Promise<Outcome<T>>) {
    // Assigned before any await, so concurrent callers always see it.
    e.pending = work().finally(() => { e.pending = undefined; });
    return this.wait(e.pending);
  }

  private async execute(key: string, e: Entry<T>, req: Request): Promise<Outcome<T>> {
    e.state = "running";
    try {
      e.result = await this.o.run(req);
      e.state = "succeeded";
      return { status: "succeeded", result: e.result, replayed: false };
    } catch (err) {
      if (err instanceof NothingWritten) {
        this.entries.delete(key);
        return { status: "failed", error: err.message };
      }
      e.state = "unknown";
      return { status: "needs_review" };
    }
  }

  private reconcile(key: string, e: Entry<T>, req: Request) {
    return this.start(e, async () => {
      const seen = await this.o.probe(req).catch(() => ({ state: "cannot_tell" as const, result: undefined }));
      if (seen.state === "not_written") return this.execute(key, e, req);
      if (seen.state === "written" && seen.result !== undefined) {
        e.state = "succeeded";
        e.result = seen.result;
        return { status: "succeeded", result: seen.result, replayed: true };
      }
      return { status: "needs_review" };
    });
  }

  /** A timeout frees the caller; it does not cancel the desktop run. */
  private wait(p: Promise<Outcome<T>>): Promise<Outcome<T>> {
    if (this.o.timeoutMs === undefined) return p;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Outcome<T>>((res) => {
      timer = setTimeout(() => res({ status: "in_progress" }), this.o.timeoutMs);
    });
    return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
  }
}
