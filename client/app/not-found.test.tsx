// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import NotFound, { metadata } from "./not-found";

afterEach(cleanup);

describe("404 page", () => {
  it("names the problem in the sign band and the tab title", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Page not found");
    expect(metadata.title).toBe("Probatio · Page not found");
  });

  it("has one line of copy and one link, back to the home page", () => {
    const { container } = render(<NotFound />);
    expect(container.querySelectorAll("p")).toHaveLength(1);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("/");
    expect(links[0].textContent).toBe("Go to the home page");
    expect(links[0].className.split(" ")).toContain("min-h-16");
  });

  it("drops colour transitions for reduced motion and hides pictograms from screen readers", () => {
    const { container } = render(<NotFound />);
    expect(container.querySelector(".sign-advance")).toBeNull();
    const animated = container.querySelectorAll("[class*='transition-']");
    expect(animated.length).toBe(1); // the home link
    for (const el of animated) {
      expect(el.className.split(" ")).toContain("motion-reduce:transition-none");
    }
    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg.getAttribute("aria-hidden")).toBe("true");
  });
});
