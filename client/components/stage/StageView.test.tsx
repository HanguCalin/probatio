// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getStage: vi.fn(), getLeaderboard: vi.fn(), warmUp: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/api/client", () => api);

import { StageView } from "./StageView";

const hidden = (v: boolean) => Object.defineProperty(document, "hidden", { configurable: true, get: () => v });

beforeEach(() => {
  vi.useFakeTimers();
  hidden(false);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  api.getStage.mockReset();
  api.getLeaderboard.mockReset();
});

const flush = () => act(async () => {});

describe("StageView", () => {
  it("shows friendly empty states and keeps the QR when the server has no runs", async () => {
    api.getStage.mockResolvedValue({ sessions: [] });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    expect(screen.getByText(/No finished runs yet/)).toBeTruthy();
    expect(screen.getByText("No bot runs yet.")).toBeTruthy();
    expect(screen.getByText("Nobody on the board yet.")).toBeTruthy();
    expect(screen.getByText("No human runs yet.")).toBeTruthy();
    expect(screen.getByRole("img", { name: /QR code: .*\/play$/ })).toBeTruthy();
  });

  it("polls every 3 s, keeps the last data on an error, and stops while the tab is hidden", async () => {
    const row = { nickname: "Subject-1", actor: "human", humanness: 0.9, decision: "pass", families: { motor: 1, physical: 0, behaviour: 0, env: 0, trap: 0 } };
    api.getStage.mockResolvedValue({ sessions: [row] });
    api.getLeaderboard.mockResolvedValue([{ nickname: "Subject-1", humanness: 0.9, actor: "human" }]);
    render(<StageView />);
    await flush();
    expect(api.getStage).toHaveBeenCalledTimes(1);

    api.getStage.mockRejectedValueOnce(new Error("offline"));
    await act(async () => vi.advanceTimersByTime(3000));
    expect(api.getStage).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Reconnecting…")).toBeTruthy();
    expect(screen.getAllByText("Subject-1").length).toBeGreaterThan(0); // last data still shown

    hidden(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => vi.advanceTimersByTime(30000));
    expect(api.getStage).toHaveBeenCalledTimes(2);

    hidden(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(api.getStage).toHaveBeenCalledTimes(3);
    expect(screen.queryByText("Reconnecting…")).toBeNull();
  });

  it("stops polling when the page goes away", async () => {
    api.getStage.mockResolvedValue({ sessions: [] });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    cleanup();
    await act(async () => vi.advanceTimersByTime(30000));
    expect(api.getStage).toHaveBeenCalledTimes(1);
  });

  describe("leaderboard rows", () => {
    const entries = Array.from({ length: 8 }, (_, i) => ({ nickname: `Player-${i + 1}`, humanness: 0.5, actor: "human" }));
    let boxPx = 0;
    let wide = false;
    beforeEach(() => {
      api.getStage.mockResolvedValue({ sessions: [] });
      api.getLeaderboard.mockResolvedValue(entries);
      vi.stubGlobal("matchMedia", (q: string) => ({ matches: wide && q.includes("1536"), addEventListener() {}, removeEventListener() {} }));
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(private cb: () => void) {}
          observe() {
            this.cb();
          }
          disconnect() {}
        },
      );
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => boxPx);
    });
    afterEach(() => vi.unstubAllGlobals());

    it("shows up to 8 rows below 2xl, where the box grows with its content (even if it measures small)", async () => {
      wide = false;
      boxPx = 58; // what a one-row box measures: must not feed back into a one-row cut
      api.getLeaderboard.mockResolvedValue([...entries, ...entries.map((e) => ({ ...e, nickname: `${e.nickname}b` }))]);
      render(<StageView />);
      await flush();
      expect(screen.getAllByText(/^Player-\d$/)).toHaveLength(8);
      expect(screen.queryAllByText(/^Player-\db$/)).toHaveLength(0);
    });

    it("cuts to whole rows that fit when the one-screen layout fixes the height", async () => {
      wide = true;
      boxPx = 2 + 56 * 3 + 30; // three rows and a bit
      render(<StageView />);
      await flush();
      expect(screen.getAllByText(/^Player-\d$/).map((e) => e.textContent)).toEqual(["Player-1", "Player-2", "Player-3"]);
    });
  });
});
