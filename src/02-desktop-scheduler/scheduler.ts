export interface Job {
  id: string;
  arrival: number;
  duration: number;
  account: string; // legacy apps often allow one live session per login
  record: string; // e.g. a patient chart, locked while being edited
}

export interface Placement { job: Job; desktop: number; start: number; end: number }

export type Policy = "global-fifo" | "conflict-aware";

/**
 * Discrete-event scheduler. A job starts only when a desktop, its account and
 * its record are all free. All are taken at once, so deadlock is impossible.
 * No starvation: the queue is scanned oldest first and a waiting job's record is
 * held back, so it is first in line when its account is released.
 */
export function schedule(jobs: Job[], desktops: number, policy: Policy): Placement[] {
  if (desktops < 1) throw new RangeError("need at least one desktop");
  const arrivals = [...jobs].sort((a, b) => a.arrival - b.arrival);
  const queue: Job[] = [];
  const running: Placement[] = [];
  const done: Placement[] = [];
  const free = Array.from({ length: desktops }, (_, i) => i);
  let now = 0;
  let next = 0;

  while (done.length < jobs.length) {
    for (let i = running.length - 1; i >= 0; i--) {
      if (running[i]!.end <= now) free.push(...running.splice(i, 1).map((p) => p.desktop));
    }
    while (next < arrivals.length && arrivals[next]!.arrival <= now) queue.push(arrivals[next++]!);

    const accounts = new Set(running.map((p) => p.job.account));
    const records = new Set(running.map((p) => p.job.record));

    for (let i = 0; i < queue.length && free.length > 0; ) {
      const job = queue[i]!;
      if (!accounts.has(job.account) && !records.has(job.record)) {
        const p = { job, desktop: free.pop()!, start: now, end: now + job.duration };
        running.push(p);
        done.push(p);
        accounts.add(job.account);
        records.add(job.record);
        queue.splice(i, 1);
        continue;
      }
      if (policy === "global-fifo") break;
      records.add(job.record); // later writes to this record must not overtake
      i++;
    }

    const upcoming = [...running.map((p) => p.end), arrivals[next]?.arrival ?? Infinity];
    const t = Math.min(...upcoming);
    if (done.length < jobs.length) {
      if (!Number.isFinite(t)) throw new Error("scheduler stalled");
      now = t;
    }
  }
  return done;
}

export function stats(placements: Placement[], desktops: number) {
  const makespan = Math.max(0, ...placements.map((p) => p.end));
  const waits = placements.map((p) => p.start - p.job.arrival).sort((a, b) => a - b);
  const busy = placements.reduce((s, p) => s + p.job.duration, 0);
  return {
    makespan,
    meanWait: waits.reduce((s, w) => s + w, 0) / (waits.length || 1),
    p95Wait: waits[Math.max(0, Math.ceil(waits.length * 0.95) - 1)] ?? 0,
    utilization: makespan ? busy / (makespan * desktops) : 0,
  };
}
