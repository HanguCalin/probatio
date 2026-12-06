import { describe, expect, it } from "vitest";
import type { Actor, Decision, LeaderboardEntry, StageSession } from "@/lib/api/types";
import {
  attackMatrix,
  cellState,
  formatPercent,
  formatPts,
  humanFalsePositives,
  labelledEntries,
  latestPerActor,
  liveSummary,
  rowsThatFit,
} from "./aggregate";
import {
  axisAngle,
  clampScore,
  describeFamilies,
  familyValues,
  formatScore,
  INNER_SHARE,
  radarPoints,
  scoreToRadius,
} from "./radarGeometry";

const row = (
  nickname: string,
  actor: Actor | null,
  decision: Decision = "pass",
  families: Partial<StageSession["families"]> = {},
  humanness = 0.5,
): StageSession => ({
  nickname,
  actor,
  humanness,
  decision,
  families: { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0, ...families },
});

describe("radar geometry", () => {
  const R = 100;
  const rMin = R * INNER_SHARE;

  it("maps −2 to the inner ring, +2 to the outer ring and 0 exactly halfway", () => {
    expect(scoreToRadius(-2, R)).toBe(rMin);
    expect(scoreToRadius(2, R)).toBe(R);
    expect(scoreToRadius(0, R)).toBe((rMin + R) / 2);
  });

  it("is linear, and negatives fall inside the 0 ring", () => {
    expect(scoreToRadius(1, R) - scoreToRadius(0, R)).toBeCloseTo(scoreToRadius(0, R) - scoreToRadius(-1, R));
    expect(scoreToRadius(-0.1, R)).toBeLessThan(scoreToRadius(0, R));
    expect(scoreToRadius(0.1, R)).toBeGreaterThan(scoreToRadius(0, R));
  });

  it("clamps values outside ±2 and treats non-numbers as 0", () => {
    expect(scoreToRadius(7, R)).toBe(R);
    expect(scoreToRadius(-9, R)).toBe(rMin);
    expect(scoreToRadius(Number.NaN, R)).toBe(scoreToRadius(0, R));
    expect(scoreToRadius(Number.POSITIVE_INFINITY, R)).toBe(scoreToRadius(0, R));
    expect(clampScore(-2.5)).toBe(-2);
    expect(clampScore(1.3)).toBe(1.3);
  });

  it("puts the first axis straight up and goes clockwise", () => {
    expect(axisAngle(0, 5)).toBeCloseTo(-Math.PI / 2);
    expect(axisAngle(1, 4)).toBeCloseTo(0); // right
    expect(axisAngle(2, 4)).toBeCloseTo(Math.PI / 2); // down (SVG y grows downwards)
  });

  it("builds polygon points from the values", () => {
    // 4 axes for easy numbers: up, right, down, left around (0, 0).
    const pts = radarPoints([2, 0, -2, 2], 0, 0, R)
      .split(" ")
      .map((p) => p.split(",").map(Number));
    expect(pts[0][0]).toBeCloseTo(0);
    expect(pts[0][1]).toBeCloseTo(-R);
    expect(pts[1][0]).toBeCloseTo((rMin + R) / 2);
    expect(pts[2][1]).toBeCloseTo(rMin);
    expect(pts[3][0]).toBeCloseTo(-R);
  });

  it("orders family values motor, physical, behaviour, env, trap; missing → 0, clamped", () => {
    expect(familyValues({ trap: -5, motor: 1.5, env: 0.25 })).toEqual([1.5, 0, 0, 0.25, -2]);
  });

  it("formats scores with a sign, one decimal and a real minus", () => {
    expect(formatScore(1.64)).toBe("+1.6");
    expect(formatScore(-1.4)).toBe("−1.4");
    expect(formatScore(0.02)).toBe("0");
    expect(formatScore(-3)).toBe("−2.0");
    expect(describeFamilies({ motor: 1.6, trap: -2 })).toBe("Movement +1.6, Physical 0, Behaviour 0, Device 0, Traps −2.0");
  });
});

describe("latestPerActor", () => {
  it("keeps the first (newest) row per actor, humans first then bots, skipping actorless rows", () => {
    const rows = [
      row("bot-new", "smart_bot"),
      row("guest", null),
      row("h-new", "human"),
      row("bot-old", "smart_bot"),
      row("h-old", "human"),
      row("replay", "replay"),
    ];
    expect(latestPerActor(rows).map((s) => s.nickname)).toEqual(["h-new", "bot-new", "replay"]);
  });

  it("returns nothing for an empty list", () => {
    expect(latestPerActor([])).toEqual([]);
  });
});

describe("labelledEntries", () => {
  it("keeps only rows with a known actor, in the server's order, like GET /stage", () => {
    const entries = [
      { nickname: "a", humanness: 0.95, actor: "human" },
      { nickname: "rehearsal", humanness: 0.95, actor: null },
      { nickname: "b", humanness: 0.6, actor: "smart_bot" },
      { nickname: "odd", humanness: 0.5, actor: "someone_else" as Actor },
      { nickname: "c", humanness: 0.4, actor: "human" },
    ] satisfies LeaderboardEntry[];
    expect(labelledEntries(entries).map((e) => e.nickname)).toEqual(["a", "b", "c"]);
    expect(labelledEntries([])).toEqual([]);
  });
});

describe("attackMatrix", () => {
  it("averages each family per bot actor and counts its sessions", () => {
    const rows = [
      row("a", "browser_use", "escalate", { motor: -2, trap: -2 }),
      row("b", "browser_use", "step_up", { motor: -1, trap: 0 }),
      row("c", "smart_bot", "step_up", { motor: 1.2 }),
      row("h", "human", "pass", { motor: 2 }),
    ];
    const m = attackMatrix(rows);
    expect(m.map((r) => r.actor)).toEqual(["browser_use", "smart_bot", "replay"]);
    expect(m[0].count).toBe(2);
    expect(m[0].means.motor).toBeCloseTo(-1.5);
    expect(m[0].means.trap).toBeCloseTo(-1);
    expect(m[1].count).toBe(1);
    expect(m[1].means.motor).toBeCloseTo(1.2);
  });

  it("gives an empty row (count 0, null means) for an actor with no sessions", () => {
    const replay = attackMatrix([])[2];
    expect(replay.count).toBe(0);
    expect(Object.values(replay.means).every((v) => v === null)).toBe(true);
  });

  it("ignores non-finite family values instead of poisoning the mean", () => {
    const rows = [row("a", "replay", "step_up", { env: -1 }), row("b", "replay", "step_up", { env: Number.NaN })];
    expect(attackMatrix(rows)[2].means.env).toBe(-1);
  });
});

describe("cellState", () => {
  it("caught at −0.5 or lower, beaten at +0.5 or higher, otherwise no evidence", () => {
    expect(cellState(-0.5)).toBe("caught");
    expect(cellState(-1.8)).toBe("caught");
    expect(cellState(0.5)).toBe("beaten");
    expect(cellState(-0.49)).toBe("none");
    expect(cellState(0.2)).toBe("none");
    expect(cellState(null)).toBe("none");
  });
});

describe("humanFalsePositives", () => {
  it("counts human sessions whose decision is not pass, and their share", () => {
    const rows = [
      row("h1", "human", "pass"),
      row("h2", "human", "step_up"),
      row("h3", "human", "escalate"),
      row("h4", "human", "pass"),
      row("bot", "browser_use", "step_up"),
    ];
    expect(humanFalsePositives(rows)).toEqual({ humans: 4, flagged: 2, share: 0.5 });
  });

  it("has no share before the first human session", () => {
    expect(humanFalsePositives([row("bot", "replay", "step_up")])).toEqual({ humans: 0, flagged: 0, share: null });
  });
});

describe("formatPercent", () => {
  it("rounds and clamps, dash for missing", () => {
    expect(formatPercent(0.914)).toBe("91%");
    expect(formatPercent(1.2)).toBe("100%");
    expect(formatPercent(null)).toBe("–");
    expect(formatPercent(Number.NaN)).toBe("–");
  });
});

describe("qrPath", () => {
  it("encodes the text as a square grid of dark modules", async () => {
    const { qrPath } = await import("./qr");
    const { size, d } = qrPath("https://example.test/play");
    expect(size).toBeGreaterThanOrEqual(21); // version 1 is 21×21
    expect((size - 17) % 4).toBe(0); // every QR version is 4k + 17 modules wide
    // The top-left finder pattern: its corner module is dark, the module just inside its ring is light.
    expect(d.startsWith("M0 0h1v1h-1z")).toBe(true);
    expect(d).not.toContain("M1 1h1");
  });
});

describe("rowsThatFit", () => {
  it("shows every row when the layout doesn't fix the height, or before layout", () => {
    expect(rowsThatFit(20, null, 56)).toBe(20);
    expect(rowsThatFit(20, 0, 56)).toBe(20);
  });

  it("caps rows when the layout doesn't fix the height, but never when it does", () => {
    expect(rowsThatFit(20, null, 56, 8)).toBe(8);
    expect(rowsThatFit(5, null, 56, 8)).toBe(5);
    expect(rowsThatFit(20, 2 + 56 * 12, 56, 8)).toBe(12); // the 2xl cut is not capped
  });

  it("cuts to whole rows (2px for the top rule), at least one, at most all", () => {
    expect(rowsThatFit(20, 2 + 56 * 5, 56)).toBe(5);
    expect(rowsThatFit(20, 2 + 56 * 5 - 1, 56)).toBe(4);
    expect(rowsThatFit(20, 30, 56)).toBe(1);
    expect(rowsThatFit(3, 2000, 56)).toBe(3);
  });
});

describe("liveSummary", () => {
  it("is empty with no runs", () => {
    expect(liveSummary([])).toEqual({ humans: 0, humanPct: null, bots: 0, botPct: null, gapPts: null, botRuns: 0, botsStopped: 0 });
  });

  it("averages people and bots separately and the gap adds up from the shown percents", () => {
    const s = liveSummary([
      row("a", "human", "pass", {}, 0.93),
      row("b", "human", "step_up", {}, 0.62),
      row("c", "smart_bot", "step_up", {}, 0.35),
      row("d", "browser_use", "escalate", {}, 0.12),
      row("e", "replay", "pass", {}, 0.4),
      row("f", null, "pass", {}, 0.99), // no actor: in neither average
    ]);
    expect(s.humanPct).toBe(78); // (93 + 62) / 2 = 77.5
    expect(s.botPct).toBe(29); // (35 + 12 + 40) / 3
    expect(s.gapPts).toBe(49);
    expect(s).toMatchObject({ humans: 2, bots: 3, botRuns: 3, botsStopped: 2 });
  });

  it("has no gap with only one side, clamps humanness to 0–1 and skips non-numbers", () => {
    const s = liveSummary([row("a", "human", "pass", {}, 1.4), row("b", "human", "pass", {}, Number.NaN)]);
    expect(s).toMatchObject({ humans: 1, humanPct: 100, botPct: null, gapPts: null });
    const bad = liveSummary([row("c", "smart_bot", "step_up", {}, Number.NaN)]);
    expect(bad).toMatchObject({ bots: 0, botPct: null, botRuns: 1, botsStopped: 1 });
  });

  it("formats points with a sign", () => {
    expect(formatPts(42)).toBe("+42 pts");
    expect(formatPts(-5)).toBe("−5 pts");
    expect(formatPts(0)).toBe("0 pts");
    expect(formatPts(null)).toBe("–");
  });
});
