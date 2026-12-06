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

  it("shows the live summary: averages, the gap and how many bot runs were stopped", async () => {
    const fam = { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0 };
    api.getStage.mockResolvedValue({
      sessions: [
        { nickname: "Ana", actor: "human", humanness: 0.9, decision: "pass", families: fam },
        { nickname: "B1", actor: "smart_bot", humanness: 0.35, decision: "step_up", families: fam },
        { nickname: "B2", actor: "browser_use", humanness: 0.15, decision: "escalate", families: fam },
      ],
    });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    const strip = screen.getByLabelText("Live summary");
    expect(strip.textContent).toContain("Humans avg90%");
    expect(strip.textContent).toContain("Bots avg25%");
    expect(strip.textContent).toContain("Separation+65 pts");
    expect(strip.textContent).toContain("Bots stopped2 of 2");
    expect(screen.getByText(/Video never leaves your device/)).toBeTruthy();
  });

  it("shows dashes in the summary before any run", async () => {
    api.getStage.mockResolvedValue({ sessions: [] });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    expect(screen.getByLabelText("Live summary").textContent).toBe("Humans avg–Bots avg–Separation–Bots stopped–");
  });

  it("shows dashes in the summary while the first poll is still pending", async () => {
    api.getStage.mockReturnValue(new Promise(() => {}));
    api.getLeaderboard.mockReturnValue(new Promise(() => {}));
    render(<StageView />);
    await flush();
    expect(screen.getByLabelText("Live summary").textContent).toBe("Humans avg–Bots avg–Separation–Bots stopped–");
  });

  it("shows bots only with no gap, and a negative gap with a minus sign", async () => {
    const fam = { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0 };
    const bot = { nickname: "B1", actor: "smart_bot", humanness: 0.9, decision: "pass", families: fam };
    api.getStage.mockResolvedValue({ sessions: [bot] });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    expect(screen.getByLabelText("Live summary").textContent).toBe("Humans avg–Bots avg90%Separation–Bots stopped0 of 1");

    api.getStage.mockResolvedValue({ sessions: [bot, { ...bot, nickname: "Ana", actor: "human", humanness: 0.6 }] });
    await act(async () => vi.advanceTimersByTime(3000));
    expect(screen.getByLabelText("Live summary").textContent).toContain("Separation−30 pts");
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

  it("counts the same runs on the status line and the leaderboard: rows with no actor are left out", async () => {
    const run = (nickname: string, humanness: number) => ({
      nickname, actor: "human", humanness, decision: "pass", families: { motor: 1, physical: 0, behaviour: 0, env: 0, trap: 0 },
    });
    // Live data shape: GET /leaderboard also lists decided sessions with no actor; GET /stage doesn't.
    api.getStage.mockResolvedValue({ sessions: [run("Subject-27C3", 0.953), run("Subject-3905", 0.953)] });
    api.getLeaderboard.mockResolvedValue([
      { nickname: "Subject-3905", humanness: 0.953, actor: "human" },
      { nickname: "Subject-2E67", humanness: 0.953, actor: null },
      { nickname: "Subject-27C3", humanness: 0.953, actor: "human" },
      { nickname: "Subject-0B20", humanness: 0.646, actor: null },
    ]);
    const { container } = render(<StageView />);
    await flush();
    expect(screen.getByText("Live · 2 finished runs")).toBeTruthy();
    const board = container.querySelector("ol")!; // the leaderboard (the radars are a <ul>)
    expect(board.querySelectorAll("li")).toHaveLength(2);
    expect(board.textContent).not.toMatch(/2E67|0B20/);
    expect(board.textContent?.match(/Human/g)).toHaveLength(2); // every row shown has its badge
  });

  it("says \"latest\" when GET /stage returns a full page, so the count never claims a total", async () => {
    const row = { nickname: "S", actor: "smart_bot", humanness: 0.2, decision: "step_up", families: { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0 } };
    api.getStage.mockResolvedValue({ sessions: Array.from({ length: 200 }, () => row) });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    expect(api.getStage).toHaveBeenCalledWith(200);
    expect(api.getLeaderboard).toHaveBeenCalledWith(100); // LEADERBOARD_LIMIT: room for the rows labelledEntries drops
    expect(screen.getByText("Live · latest 200 finished runs")).toBeTruthy();
  });

  it.each([
    [199, "Live · 199 finished runs"],
    [1, "Live · 1 finished run"],
  ])("gives the plain count below a full page (%i runs)", async (n, status) => {
    const row = { nickname: "S", actor: "smart_bot", humanness: 0.2, decision: "step_up", families: { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0 } };
    api.getStage.mockResolvedValue({ sessions: Array.from({ length: n }, () => row) });
    api.getLeaderboard.mockResolvedValue([]);
    render(<StageView />);
    await flush();
    expect(screen.getByText(status)).toBeTruthy();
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
  describe("projector layout", () => {
    const run = (actor: string, nickname: string) => ({
      nickname, actor, humanness: 0.5, decision: "step_up", families: { motor: 1, physical: -1, behaviour: 0, env: 0, trap: 0 },
    });

    it("links the logo to the home page", async () => {
      api.getStage.mockResolvedValue({ sessions: [] });
      api.getLeaderboard.mockResolvedValue([]);
      render(<StageView />);
      await flush();
      expect(screen.getByRole("link", { name: "Probatio" }).getAttribute("href")).toBe("/");
    });

    it("reserves the Latest runs and Attack matrix space from the first paint, hidden from assistive tech", () => {
      api.getStage.mockReturnValue(new Promise(() => {}));        // the data never arrives: the first paint
      api.getLeaderboard.mockReturnValue(new Promise(() => {}));
      const { container } = render(<StageView />);
      const sizers = container.querySelectorAll("[aria-hidden=\"true\"].invisible");
      expect(sizers).toHaveLength(3);
      expect(sizers[0].querySelectorAll("li svg")).toHaveLength(4); // a card per actor, laid out like the real ones
      expect(sizers[1].querySelectorAll("tbody tr")).toHaveLength(3); // every bot row, at its tallest
      expect(sizers[2].textContent).toMatch(/10 of 10/);            // the filled false-positives line
      expect(screen.queryAllByRole("img", { name: /^Latest/ })).toHaveLength(0);
      expect(screen.getAllByRole("table")).toHaveLength(1);         // only the real matrix is exposed
      expect(screen.getByText("Loading…")).toBeTruthy();
      expect(screen.queryByText("No human runs yet.")).toBeNull();  // no claim before the data arrives
      // An empty matrix cell keeps its second line with a no-break space (a plain space has no height).
      const realTable = screen.getByRole("table");
      const emptyCell = realTable.querySelector("tbody td span");
      expect(emptyCell?.lastElementChild?.textContent).toBe("\u00A0");
    });

    it("exposes only the real runs once the data arrives", async () => {
      api.getStage.mockResolvedValue({ sessions: [run("human", "Ana"), run("smart_bot", "Bot-1")] });
      api.getLeaderboard.mockResolvedValue([]);
      render(<StageView />);
      await flush();
      expect(screen.getAllByRole("img", { name: /^Latest/ })).toHaveLength(2);
      expect(screen.getAllByRole("table")).toHaveLength(1);
    });
  });
});
