import { useMemo } from "react";
import { qrPath } from "./qr";

/** Graphite modules on a white field with the standard 4-module quiet zone. */
export function QrCode({ value, size = 240, label }: { value: string; size?: number; label: string }) {
  const { size: n, d } = useMemo(() => qrPath(value), [value]);
  const q = 4;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-q} ${-q} ${n + 2 * q} ${n + 2 * q}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="block bg-panel"
    >
      <path d={d} fill="var(--color-graphite)" />
    </svg>
  );
}
