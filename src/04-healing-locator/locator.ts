export interface UIElement {
  role: string;
  name: string;
  automationId: string;
  label: string; // nearest visible caption
  path: string[]; // ancestor containers, outermost first
  x: number;
  y: number;
}

export type Located =
  | { status: "found"; element: UIElement; score: number; margin: number }
  | { status: "abstain"; reason: string; score: number };

/** Levenshtein similarity in [0,1], O(n*m) time and O(m) space. */
export function similarity(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 1;
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const row = [i];
    for (let j = 1; j <= t.length; j++) {
      row[j] = Math.min(row[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return 1 - prev[t.length]! / Math.max(s.length, t.length);
}

/** Longest common subsequence of ancestor paths, normalised to [0,1]. */
function pathSimilarity(a: string[], b: string[]): number {
  const dp: number[] = new Array(b.length + 1).fill(0);
  for (const x of a) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const up = dp[j]!;
      dp[j] = x === b[j - 1] ? diag + 1 : Math.max(up, dp[j - 1]!);
      diag = up;
    }
  }
  return Math.max(a.length, b.length) ? dp[b.length]! / Math.max(a.length, b.length) : 1;
}

export function score(want: UIElement, got: UIElement): number {
  return (
    0.3 * (want.automationId !== "" && want.automationId === got.automationId ? 1 : 0) +
    0.25 * similarity(want.name, got.name) +
    0.3 * similarity(want.label, got.label) +
    0.1 * pathSimilarity(want.path, got.path) +
    0.05 * Math.max(0, 1 - Math.hypot(want.x - got.x, want.y - got.y) / 500)
  );
}

/** Returns a match only if it is good enough AND clearly better than the runner-up. */
export function locate(want: UIElement, screen: UIElement[], minScore = 0.6, minMargin = 0.08): Located {
  const ranked = screen
    .filter((e) => e.role === want.role)
    .map((element) => ({ element, score: score(want, element) }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best || best.score < minScore) return { status: "abstain", reason: "no convincing match", score: best?.score ?? 0 };
  const margin = best.score - (ranked[1]?.score ?? 0);
  if (margin < minMargin) return { status: "abstain", reason: "ambiguous match", score: best.score };
  return { status: "found", ...best, margin };
}
