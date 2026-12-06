// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HeadRule, SignBand } from "./SiteHead";

afterEach(cleanup);

describe("HeadRule", () => {
  it("keeps the wordmark plain text by default", () => {
    render(<HeadRule status="Gate 1 of 3" />);
    const banner = screen.getByRole("banner");
    expect(within(banner).queryByRole("link")).toBeNull();
    expect(within(banner).getByText("Probatio").tagName).toBe("SPAN");
  });

  it("links the wordmark to the home page with `home`", () => {
    render(<HeadRule home />);
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "Probatio" }).getAttribute("href")).toBe("/");
  });

  it("shows the status line, or nothing when there is none", () => {
    const { rerender } = render(<HeadRule status="All 3 gates done" />);
    expect(screen.getByText("All 3 gates done").className.split(" ")).toContain("tabular-nums");
    rerender(<HeadRule status={null} />);
    expect(screen.getByRole("banner").textContent).toBe("Probatio");
  });

  it("shows the Latin motto with `motto`", () => {
    render(<HeadRule motto />);
    expect(screen.getByText("Errare humanum est").getAttribute("lang")).toBe("la");
  });

  it("can't take both a motto and a status (checked by tsc)", () => {
    // @ts-expect-error: motto and status are exclusive
    const both = <HeadRule motto status="Gate 1 of 3" />;
    expect(both).toBeTruthy();
  });
});

describe("SignBand", () => {
  it("puts the title in the page heading and hides the pictogram from screen readers", () => {
    const { container } = render(<SignBand picto="hand">Are you human?</SignBand>);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Are you human?");
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
