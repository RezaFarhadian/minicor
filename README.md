# Reliability projects for desktop automation

Five small TypeScript solutions to problems that appear when software drives legacy
Windows apps through the UI. Written from Minicor's public job post, docs and blog.
Independent work: no Minicor code, and nothing here has run against a real desktop app.

## Run

Needs Node.js 20 or newer.

    npm install
    npm test        # builds, then runs 26 tests
    npm run bench   # reproduces every number below (seeded simulations)

## Projects

| # | Problem | Technique | Code (`src/`) |
|---|---------|-----------|---------------|
| 1 | A retried API call can write the same record twice | Idempotency keys, single-flight, read-before-retry | `01-idempotent-gateway` |
| 2 | Runs collide on logins and records, or queue behind each other | Atomic multi-resource scheduling | `02-desktop-scheduler` |
| 3 | A click misses, yet the run reports success | Verify-after-act state machine, checkpoints | `03-verified-runner` |
| 4 | An app update moves or renames a field | Weighted tree/string matching with abstention | `04-healing-locator` |
| 5 | A job starts degrading and nobody notices | CUSUM change detection, Wilson bound | `05-drift-monitor` |

## Results (simulated)

| # | Baseline | This code | Setup |
|---|----------|-----------|-------|
| 1 | 207 duplicate writes (naive retry) | 0 | 1,000 requests, 20% lose the response after saving |
| 2 | Makespan 12,006; mean wait 4,621 (global FIFO) | 6,677; 1,213 | 500 jobs, 8 desktops, 12 logins, 80 records, overloaded queue |
| 3 | 35.9% of runs finish (no checks) | 95.1% (1 retry), 99.7% (2) | 20 steps, 5% miss rate, 10,000 runs |
| 4 | 871 wrong fields (coordinates); 885 found (exact ID) | 0 wrong; 1,500 found, 500 escalated | 2,000 mutated forms |
| 5 | 29 calls to detect, 11.5% false alarms (last-50 rate < 90%) | 21 calls, 7.3% | success drops 97% to 80%, 2,000 trials |

## Limits

- Baselines are deliberately simple ones written here. They are not Minicor's system.
- 3 assumes screen checks are always right and misses are independent.
- 4 uses synthetic forms. The threshold was tuned on seed 4 and reported on seed 40.
  Zero wrong matches holds for this test set only.
- 5: the detector was tuned (h = 6) on a separate seed. Its false alarm rate is per 500 healthy calls.
- 1 keeps state in memory. Production needs a durable store with a unique key constraint,
  and runs interrupted by a restart must load as "unknown". Two identical requests without
  an idempotency key count as one for 24 hours.
- 1 is not exactly-once: it is only as safe as the probe that reads the target app.
