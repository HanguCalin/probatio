// /stage aggregation over GET /stage rows (contracts §1): pure functions, no DOM, no network.
import { FAMILIES, type Actor, type Family, type LeaderboardEntry, type StageSession } from "@/lib/api/types";

export const BOT_ACTORS = ["browser_use", "smart_bot", "replay"] as const satisfies readonly Actor[];
export type BotActor = (typeof BOT_ACTORS)[number];

/** Display order everywhere on the stage: the person first, then the bots. */
export const ACTOR_ORDER: readonly Actor[] = ["human", ...BOT_ACTORS];

export const ACTOR_LABELS: Record<Actor, string> = {
  human: "Human",
  browser_use: "AI agent",
  smart_bot: "Scripted bot",
  replay: "Replay attack",
};

/**
 * The newest session of each actor present, in ACTOR_ORDER. `sessions` comes newest first from the
 * server, so the first row per actor wins. Rows without an actor are left out.
 */
export function latestPerActor(sessions: readonly StageSession[]): StageSession[] {
  const first = new Map<Actor, StageSession>();
  for (const s of sessions) {
    if (s.actor && ACTOR_ORDER.includes(s.actor) && !first.has(s.actor)) first.set(s.actor, s);
  }
  return ACTOR_ORDER.flatMap((a) => first.get(a) ?? []);
}

/**
 * Leaderboard rows with a known actor, in the server's order. Same rule as the rest of /stage: GET /stage
 * lists only sessions that have an actor (contracts §1), while GET /leaderboard lists every decided session,
 * including ones with no actor stored (outside calibration mode, or /bank opened without `?actor=`,
 * contracts §7). Those are left out rather than shown without a badge or given a made-up one.
 */
export function labelledEntries(entries: readonly LeaderboardEntry[]): (LeaderboardEntry & { actor: Actor })[] {
  return entries.filter((e): e is LeaderboardEntry & { actor: Actor } => !!e.actor && ACTOR_ORDER.includes(e.actor));
}

export type MatrixRow = {
  actor: BotActor;
  /** Sessions of this actor in the list. */
  count: number;
  /** Mean family score over those sessions; null when there is no finite value to average. */
  means: Record<Family, number | null>;
};

/** Attack matrix: one row per bot actor (always all three, so the table never changes shape). */
export function attackMatrix(sessions: readonly StageSession[]): MatrixRow[] {
  return BOT_ACTORS.map((actor) => {
    const rows = sessions.filter((s) => s.actor === actor);
    const means = Object.fromEntries(
      FAMILIES.map((f) => {
        const vals = rows.map((s) => s.families?.[f]).filter((v): v is number => Number.isFinite(v));
        return [f, vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null];
      }),
    ) as Record<Family, number | null>;
    return { actor, count: rows.length, means };
  });
}

/** A mean at or past ±0.5 counts as a clear result for that layer; in between there is no evidence. */
export const CELL_THRESHOLD = 0.5;

/** `caught`: the layer stopped the bot. `beaten`: the bot looked human on it. `none`: no clear evidence. */
export type CellState = "caught" | "beaten" | "none";

export function cellState(mean: number | null): CellState {
  if (mean === null || !Number.isFinite(mean)) return "none";
  if (mean <= -CELL_THRESHOLD) return "caught";
  if (mean >= CELL_THRESHOLD) return "beaten";
  return "none";
}

export type FalsePositives = {
  humans: number;
  /** Human sessions whose decision is not `pass` (contracts §7: skipped tests included). */
  flagged: number;
  /** flagged / humans, or null with no human sessions yet. */
  share: number | null;
};

export function humanFalsePositives(sessions: readonly StageSession[]): FalsePositives {
  const humans = sessions.filter((s) => s.actor === "human");
  const flagged = humans.filter((s) => s.decision !== "pass").length;
  return { humans: humans.length, flagged, share: humans.length ? flagged / humans.length : null };
}

export type LiveSummary = {
  /** Human sessions with a finite humanness. */
  humans: number;
  /** Mean humanness of those sessions as a whole percent, or null with none. */
  humanPct: number | null;
  /** Bot sessions (BOT_ACTORS) with a finite humanness. */
  bots: number;
  botPct: number | null;
  /** humanPct − botPct in percentage points (from the rounded percents, so the shown numbers add up), or null. */
  gapPts: number | null;
  /** Bot sessions of any humanness whose decision is not `pass` (step-up or escalated). */
  botRuns: number;
  botsStopped: number;
};

const meanPct = (vals: number[]): number | null =>
  vals.length ? Math.round((vals.reduce((a, b) => a + Math.min(1, Math.max(0, b)), 0) / vals.length) * 100) : null;

/** The headline numbers for the stage: average humanness of people vs bots, and how many bot runs were stopped. */
export function liveSummary(sessions: readonly StageSession[]): LiveSummary {
  const isBot = (s: StageSession) => (BOT_ACTORS as readonly (Actor | null)[]).includes(s.actor);
  const humanVals = sessions.filter((s) => s.actor === "human").map((s) => s.humanness).filter(Number.isFinite);
  const botRows = sessions.filter(isBot);
  const botVals = botRows.map((s) => s.humanness).filter(Number.isFinite);
  const humanPct = meanPct(humanVals);
  const botPct = meanPct(botVals);
  return {
    humans: humanVals.length,
    humanPct,
    bots: botVals.length,
    botPct,
    gapPts: humanPct !== null && botPct !== null ? humanPct - botPct : null,
    botRuns: botRows.length,
    botsStopped: botRows.filter((s) => s.decision !== "pass").length,
  };
}

/** 42 → "+42 pts", −5 → "−5 pts" (typographic minus), null → "–". */
export function formatPts(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "–";
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return `${sign}${Math.abs(v)} pts`;
}

/** 0–1 → "91%"; anything else → "–". */
export function formatPercent(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
}

/** Leaderboard rows shown when the layout doesn't fix the box height (below 2xl). */
export const LEADERBOARD_CAP = 8;

/**
 * How many fixed-height rows to show in a box so none is cut in half. `boxPx` null means the layout
 * doesn't fix the box height: show up to `cap` rows. Not positive (not laid out yet): show them all.
 * Otherwise as many whole rows as fit, at least one.
 */
export function rowsThatFit(total: number, boxPx: number | null, rowPx: number, cap = Infinity): number {
  if (boxPx === null) return Math.min(total, cap);
  if (!(boxPx > 0) || !(rowPx > 0)) return total;
  return Math.min(total, Math.max(1, Math.floor((boxPx - 2) / rowPx)));
}
