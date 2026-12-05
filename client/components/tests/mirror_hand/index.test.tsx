// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";
import Test from "./index";
import { TOTAL_MS } from "./mirror";

const session: Session = { session_id: "s1", nonce: "n", plan: [{ test: "mirror_hand", params: { angle_deg: 40 } }], traps: [] };

function setup(angle_deg: number = 40) {
  const onComplete = vi.fn();
  const onSkip = vi.fn();
  render(
    <Test
      params={{ angle_deg }}
      session={session}
      device="laptop"
      reducedMotion={false}
      onComplete={onComplete}
      onSkip={onSkip}
    />,
  );
  return { onComplete, onSkip };
}

const finePointer = (fine: boolean) => {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({ matches: fine, media: q })) as typeof window.matchMedia;
};

beforeEach(() => finePointer(true));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Mirror Hand test", () => {
  it("on a touch-only device offers only Skip", () => {
    finePointer(false);
    const { onSkip } = setup();
    expect(screen.getByText(/needs a mouse or a trackpad/)).toBeTruthy();
    expect(screen.queryByTestId("mirror-area")).toBeNull();
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("with a broken angle offers only Skip", () => {
    setup(Number.NaN);
    expect(screen.queryByTestId("mirror-area")).toBeNull();
    expect(screen.getByTestId("test-skip-btn")).toBeTruthy();
  });

  it("shows the area and Skip before Start; Skip during the test calls onSkip once and never onComplete", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const { onComplete, onSkip } = setup();
    expect(screen.getByTestId("mirror-area")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start tracing" }));
    expect(screen.getByTestId("mirror-area").className).toContain("cursor-none");
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    act(() => vi.advanceTimersByTime(TOTAL_MS + 500));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("with no hand movement, the test ends after the time runs out as a skip (no features to send)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const { onComplete, onSkip } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Start tracing" }));
    act(() => vi.advanceTimersByTime(TOTAL_MS - 100));
    expect(onSkip).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(600));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
