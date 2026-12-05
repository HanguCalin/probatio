import { useId } from "react";
import { FAMILIES, type Family } from "@/lib/api/types";
import {
  axisAngle,
  describeFamilies,
  FAMILY_LABELS,
  familyValues,
  polar,
  radarPoints,
  scoreToRadius,
} from "./radarGeometry";

/** Fill of the value shape. `sign` and `panel` sit on graphite; `graphite` sits on floor or panel. */
export type RadarTone = "sign" | "panel" | "graphite";

const FILL: Record<RadarTone, string> = {
  sign: "var(--color-sign)",
  panel: "var(--color-panel)",
  graphite: "var(--color-graphite)",
};

/** What reads on top of each fill (the 0 ring and the % where they cross the shape). */
const ON_FILL: Record<RadarTone, string> = {
  sign: "var(--color-graphite)",
  panel: "var(--color-graphite)",
  graphite: "var(--color-panel)",
};

/**
 * Five-axis family radar (contracts §1: motor, physical, behaviour, env, trap, each in [−2, +2]).
 * The bold ring is 0: a shape inside it is evidence against a person, outside it evidence for one.
 * Axis labels and the 0 ring use `currentColor`, so set the text colour on the parent. Pure SVG.
 */
export function Radar({
  families,
  size = 280,
  label,
  humanness,
  tone = "graphite",
  labelSize,
}: {
  families: Partial<Record<Family, number>>;
  size?: number;
  /** Who this is, for screen readers (e.g. "Latest human"). */
  label?: string;
  /** 0–1; shown as a percentage in the middle when given. */
  humanness?: number;
  tone?: RadarTone;
  /** Axis label size in SVG units (default scales with `size`); raise it for a projector. */
  labelSize?: number;
}) {
  const fontSize = labelSize ?? Math.max(12, size * 0.065);
  // Room around the shape for the axis labels: wide on the sides ("Physical", "Behaviour"), a line above and below.
  const gap = fontSize * 0.7;
  const padX = fontSize * 5.4;
  const padY = gap + fontSize;
  const w = size + padX * 2;
  const h = size + padY * 2;
  const cx = w / 2;
  const cy = h / 2;
  const r = size / 2;
  const n = FAMILIES.length;
  const clipId = `radar-${useId().replace(/:/g, "")}`;
  const values = familyValues(families);
  const pct = humanness !== undefined && Number.isFinite(humanness) ? Math.round(Math.min(1, Math.max(0, humanness)) * 100) : null;
  const shape = radarPoints(values, cx, cy, r);
  const ring = (v: number) => radarPoints(Array(n).fill(v), cx, cy, r);

  const aria = [label, pct !== null ? `${pct}% human` : null, describeFamilies(families)].filter(Boolean).join(". ");

  return (
    <svg
      role="img"
      aria-label={aria}
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      className="block h-auto max-w-full"
    >
      <g aria-hidden="true">
        {/* Value shape first; the grid is drawn over it so the rings stay readable inside it. */}
        <defs>
          <clipPath id={clipId}>
            <polygon points={shape} />
          </clipPath>
        </defs>
        <polygon points={shape} fill={FILL[tone]} stroke={FILL[tone]} strokeWidth={2} strokeLinejoin="round" />
        {/* The middle (inside the −2 ring) is always filled, so the % has a ground even for an all −2 shape. */}
        {pct !== null && <circle cx={cx} cy={cy} r={scoreToRadius(-2, r)} fill={FILL[tone]} />}
        {[-2, -1, 1, 2].map((v) => (
          <polygon key={v} points={ring(v)} fill="none" stroke="var(--color-rule)" strokeWidth={1} />
        ))}
        {FAMILIES.map((f, i) => {
          const [x1, y1] = polar(cx, cy, scoreToRadius(-2, r), axisAngle(i, n));
          const [x2, y2] = polar(cx, cy, r, axisAngle(i, n));
          return <line key={f} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-rule)" strokeWidth={1} />;
        })}
        {/* The 0 ring: the ground's text colour outside the shape, the fill's contrast colour inside it. */}
        <polygon points={ring(0)} fill="none" stroke="currentColor" strokeWidth={3} />
        <polygon points={ring(0)} fill="none" stroke={ON_FILL[tone]} strokeWidth={3} clipPath={`url(#${clipId})`} />
        {FAMILIES.map((f, i) => {
          const [x, y] = polar(cx, cy, r + gap, axisAngle(i, n));
          return (
            <text
              key={f}
              x={x}
              y={y}
              textAnchor={Math.abs(x - cx) < 1 ? "middle" : x > cx ? "start" : "end"}
              dominantBaseline="middle"
              fill="currentColor"
              fontSize={fontSize}
              fontWeight={600}
            >
              {FAMILY_LABELS[f]}
            </text>
          );
        })}
        {pct !== null && (
          <text
            x={cx}
            y={cy}
            textAnchor="middle"
            dominantBaseline="central"
            fill={ON_FILL[tone]}
            fontSize={size * 0.09}
            fontWeight={800}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {pct}%
          </text>
        )}
      </g>
    </svg>
  );
}
