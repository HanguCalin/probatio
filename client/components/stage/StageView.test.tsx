// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getStage: vi.fn(), getLeaderboard: vi.fn() }));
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
});
