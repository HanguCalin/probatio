/**
 * Small 2D helpers for MediaPipe landmarks. Pure, no DOM.
 * Coordinates are MediaPipe's normalised image coordinates (0..1, x to the right, y down) in the
 * camera's true orientation: NOT the mirrored selfie preview. A user's left side is at larger x.
 */

export type Point = { x: number; y: number };
/** Axis-aligned box, x0 <= x1 and y0 <= y1. */
export type Box = { x0: number; y0: number; x1: number; y1: number };

/** Bounding box of the points, or null when there are none. */
export function boxOf(points: readonly Point[]): Box | null {
  if (points.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

export const boxWidth = (b: Box): number => b.x1 - b.x0;
export const boxArea = (b: Box): number => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
export const boxCenter = (b: Box): Point => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });

export function intersectionArea(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Share of `target`'s area that `cover` overlaps, 0..1 (0 for an empty target). */
export function coverage(cover: Box, target: Box): number {
  const area = boxArea(target);
  return area > 0 ? Math.min(1, intersectionArea(cover, target) / area) : 0;
}

export function inBox(p: Point, b: Box, margin = 0): boolean {
  return p.x >= b.x0 - margin && p.x <= b.x1 + margin && p.y >= b.y0 - margin && p.y <= b.y1 + margin;
}

export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
