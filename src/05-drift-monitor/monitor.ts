/** 95% Wilson lower bound: the success rate the evidence actually supports. */
export function wilsonLowerBound(successes: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = successes / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}

export interface Detector { observe(ok: boolean): boolean }

/** Bernoulli CUSUM: accumulates evidence that success fell from p0 to p1. O(1) memory. */
export class Cusum implements Detector {
  private s = 0;
  private readonly up: number;
  private readonly down: number;
  constructor(p0 = 0.97, p1 = 0.8, private readonly h = 6) {
    if (!(p1 > 0 && p1 < p0 && p0 < 1)) throw new RangeError("need 0 < p1 < p0 < 1");
    this.up = Math.log((1 - p1) / (1 - p0));
    this.down = Math.log(p1 / p0);
  }
  observe(ok: boolean): boolean {
    this.s = Math.max(0, this.s + (ok ? this.down : this.up));
    return this.s >= this.h;
  }
}

/** Baseline: alarm when the last `size` calls dip below `floor`. */
export class Window implements Detector {
  private calls: boolean[] = [];
  constructor(private readonly size = 50, private readonly floor = 0.9) {}
  observe(ok: boolean): boolean {
    this.calls.push(ok);
    if (this.calls.length > this.size) this.calls.shift();
    return this.calls.length === this.size && this.calls.filter(Boolean).length / this.size < this.floor;
  }
}

export type CallResult = "ok" | "automation" | "bad_input" | "system" | "external";

/** Only automation failures say the job itself drifted. */
export function feed(d: Detector, result: CallResult): boolean {
  if (result === "ok") return d.observe(true);
  if (result === "automation") return d.observe(false);
  return false;
}
