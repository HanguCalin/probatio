// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Home from "./page";

afterEach(cleanup);

describe("home page", () => {
  it("shows the sign band title and one sentence on what Probatio is", () => {
    render(<Home />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Are you human?");
    expect(screen.getByText(/^Probatio checks whether you.re human/)).toBeTruthy();
  });

  it("links Play, Stage and Bank as rows, in that order", () => {
    render(<Home />);
    const links = within(screen.getByRole("navigation", { name: "Pages" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/play", "/stage", "/bank"]);
    // Each row's accessible name starts with the page name, so a screen reader hears it first.
    expect(screen.getByRole("link", { name: /^Play/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Stage/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Bank/ })).toBeTruthy();
  });

  it("makes every row a touch target of at least 44 px (min-h-16 = 64 px)", () => {
    render(<Home />);
    for (const a of within(screen.getByRole("navigation")).getAllByRole("link")) {
      expect(a.className.split(" ")).toContain("min-h-16");
    }
  });

  it("has no sign-advance animation and drops colour transitions for reduced motion", () => {
    const { container } = render(<Home />);
    expect(container.querySelector(".sign-advance")).toBeNull();
    const animated = container.querySelectorAll("[class*='transition-']");
    expect(animated.length).toBe(3); // the three rows
    for (const el of animated) {
      expect(el.className.split(" ")).toContain("motion-reduce:transition-none");
    }
  });

  it("hides the pictograms from screen readers", () => {
    const { container } = render(<Home />);
    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg.getAttribute("aria-hidden")).toBe("true");
  });
});
