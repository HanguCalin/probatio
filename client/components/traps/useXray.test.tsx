// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

async function mount() {
  vi.resetModules();
  const { useXray } = await import("./useXray");
  function Probe() {
    return <p>{useXray() ? "on" : "off"}</p>;
  }
  render(<Probe />);
}

const press = () =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyX", key: "X" }));
  });

describe("useXray", () => {
  it("off by default; Alt+Shift+X toggles it on and off", async () => {
    await mount();
    expect(screen.getByText("off")).toBeTruthy();
    press();
    expect(screen.getByText("on")).toBeTruthy();
    press();
    expect(screen.getByText("off")).toBeTruthy();
  });

  it("?xray=1 starts it on", async () => {
    window.history.replaceState(null, "", "/play?xray=1");
    await mount();
    expect(screen.getByText("on")).toBeTruthy();
  });
});
