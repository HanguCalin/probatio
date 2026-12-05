// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Radar } from "./Radar";

afterEach(cleanup);

describe("Radar", () => {
  it("is one labelled image listing every family score, with the % in the middle when given", () => {
    const { container } = render(<Radar label="Latest human" humanness={0.914} families={{ motor: 1.6, trap: -2 }} />);
    const img = screen.getByRole("img");
    expect(img.getAttribute("aria-label")).toBe(
      "Latest human. 91% human. Movement +1.6, Physical 0, Behaviour 0, Device 0, Traps −2.0",
    );
    expect(container.querySelector("text:last-of-type")?.textContent).toBe("91%");
    expect(container.querySelector("circle")).not.toBeNull(); // filled middle behind the %
  });

  it("leaves the middle empty without humanness", () => {
    const { container } = render(<Radar families={{ motor: 1 }} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Movement +1.0, Physical 0, Behaviour 0, Device 0, Traps 0");
    expect([...container.querySelectorAll("text")].some((t) => t.textContent?.includes("%"))).toBe(false);
    expect(container.querySelector("circle")).toBeNull();
  });
});
