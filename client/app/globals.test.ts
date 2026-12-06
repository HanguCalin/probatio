import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// jsdom does not apply stylesheets or media queries, so these read the rules as text.
const css = readFileSync(path.join(import.meta.dirname, "globals.css"), "utf8");

/** End index (exclusive) of the block whose `{` is the first one at or after `start`. */
function blockEnd(start: number): number {
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return i + 1;
  }
  throw new Error(`unclosed block at ${start}`);
}

/** The text of the first block whose header matches, up to its closing brace. */
function block(header: RegExp): string {
  const start = css.search(header);
  expect(start, `no block matching ${header}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, blockEnd(start));
}

describe("globals.css", () => {
  it("turns off hover and focus transitions on controls under reduced motion", () => {
    const reduced = block(/@media \(prefers-reduced-motion: reduce\)/);
    expect(reduced).toMatch(/a, button, summary, \[role="button"\] \{ transition: none; \}/);
    // Unlayered, so it beats any layered transition utility: not inside any `@layer … {` block.
    const media = css.indexOf("@media (prefers-reduced-motion: reduce)");
    const layers = [...css.matchAll(/@layer[^;{]*\{/g)].map((m) => [m.index, blockEnd(m.index)]);
    expect(layers.length).toBeGreaterThan(0);
    for (const [start, end] of layers) expect(media < start || media >= end).toBe(true);
  });

  it("gives controls a 150ms colour transition and nothing that moves", () => {
    const base = block(/@layer base/);
    // At rest the ring is transparent with style none, so forced-colours mode draws no ring on unfocused controls.
    expect(base).toMatch(/a, button, summary, \[role="button"\] \{[^}]*outline: 3px none transparent;/);
    expect(base).toContain("transition-duration: 150ms;");
    const props = /transition-property: ([^;]+);/.exec(base)?.[1].split(", ") ?? [];
    expect(props).toEqual(["color", "background-color", "border-color", "text-decoration-color", "outline-color"]);
  });

  it("rings graphite by default and yellow only inside a graphite ground, never on the element itself", () => {
    const base = block(/@layer base/);
    expect(base).toMatch(/:focus-visible \{\s*outline: 3px solid var\(--color-graphite\);\s*outline-offset: 3px;/);
    expect(base).toMatch(/\.on-graphite :focus-visible \{\s*outline-color: var\(--color-sign\);/);
    // A graphite button on the floor must not get the yellow ring (1.21:1 against the floor).
    expect(css).not.toMatch(/\.on-graphite:focus-visible/);
  });
});
