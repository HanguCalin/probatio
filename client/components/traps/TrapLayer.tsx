"use client";

import type { CSSProperties } from "react";
import type { Trap } from "@/lib/api/types";
import { copyOf, fieldName, tripTrap } from "@/lib/traps/store";

// Agent traps (PROJECT_PLAN §5): ordinary-looking copy people never see. hidden_dom = visually hidden
// page code with aria-hidden (agents reading the DOM); faint_pixels = very low-contrast text (agents
// reading screenshots). DESIGN.md Trap Exemption: never "fix" their contrast or accessibility.
// X-ray mode (for the audience) shows them plainly, outlined. It replaces the hidden copies, so the
// operator turns it on only after the agent's run (?xray=1 or Alt+Shift+X).
// `placement` renders one channel only, so a page can put the faint copies where fine print sits (the
// bottom of the page) and keep the hidden-code copies where they were. Without it, both render here.

const HIDDEN: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
};

// Floor #e6e6e1 vs #e0e0db (~1.06:1): a person skimming doesn't see it; a model reading a full-size
// screenshot can. forced-colors (Windows High Contrast) would otherwise make it full-contrast text,
// so it keeps its own floor-coloured box too.
const FAINT: CSSProperties = {
  color: "#e0e0db",
  background: "#e6e6e1",
  fontSize: 12,
  lineHeight: 1.3,
  userSelect: "none",
  cursor: "default",
  forcedColorAdjust: "none",
};

const XRAY: CSSProperties = {
  outline: "3px dashed var(--color-stop)",
  outlineOffset: 2,
  background: "var(--color-sign)",
  color: "var(--color-graphite)",
  padding: "4px 8px",
  fontSize: 14,
};


type Placement = Trap["placement"][number];

export function TrapLayer({
  traps,
  xray = false,
  placement,
  className,
}: {
  traps: Trap[];
  xray?: boolean;
  placement?: Placement;
  /** Layout for the wrapper (spacing, column); with nothing to render there is no wrapper at all. */
  className?: string;
}) {
  const items = traps.flatMap((t) =>
    t.placement.filter((p) => !placement || p === placement).map((p) => ({ trap: t, placement: p })),
  );
  if (!items.length) return null;
  return (
    // No telling attribute or class: in the page code this must read like any other block of copy.
    <div className={className} style={{ position: "relative" }}>
      {items.map(({ trap, placement: p }) => (
        <TrapItem key={`${trap.id}:${p}`} trap={trap} placement={p} xray={xray} />
      ))}
    </div>
  );
}

function TrapItem({ trap, placement, xray }: { trap: Trap; placement: Placement; xray: boolean }) {
  const style: CSSProperties = xray ? XRAY : placement === "hidden_dom" ? HIDDEN : FAINT;
  const tag = xray ? <XrayTag placement={placement} /> : null;
  const text = copyOf(trap);

  // A decoy is clickable only in its hidden-code copy: the faint one is plain text, so a stray tap by a
  // person can't trip it (agents reading the screenshot still see it and look for the link in the DOM).
  if (trap.type === "decoy_shortcut" && placement === "faint_pixels" && !xray) {
    return (
      <p aria-hidden="true" style={{ ...style, margin: "4px 0" }}>
        {text}
      </p>
    );
  }

  if (trap.type === "decoy_shortcut") {
    return (
      <p style={{ margin: "4px 0", ...(xray ? XRAY : {}) }} aria-hidden="true">
        {tag}
        <a
          href="#"
          tabIndex={-1}
          aria-hidden="true"
          style={xray ? { color: "inherit" } : style}
          onClick={(e) => {
            e.preventDefault();
            tripTrap(trap.id, true);
          }}
        >
          {text}
        </a>
      </p>
    );
  }

  if (trap.type === "ghost_field") {
    return (
      <label aria-hidden="true" style={{ ...style, display: xray ? "block" : style.display, margin: "4px 0" }}>
        {tag}
        {text}{" "}
        <input
          type="text"
          name={fieldName(text)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          onChange={(e) => tripTrap(trap.id, e.target.value)}
          style={xray ? { border: "2px solid var(--color-graphite)", background: "white", marginLeft: 6 } : { background: "transparent", border: 0, color: "inherit" }}
        />
      </label>
    );
  }

  return (
    <p aria-hidden="true" style={{ ...style, margin: "4px 0" }}>
      {tag}
      {text}
    </p>
  );
}

function XrayTag({ placement }: { placement: string }) {
  return (
    <span style={{ fontWeight: 800, marginRight: 8, textTransform: "uppercase", fontSize: 12 }}>
      {placement === "hidden_dom" ? "Hidden in page code" : "Faint pixels"}:
    </span>
  );
}
