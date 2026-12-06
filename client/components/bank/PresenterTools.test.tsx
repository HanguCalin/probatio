// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FinishResponse, Session } from "@/lib/api/types";
import { DecisionRecordPanel, buildDecisionRecord, isPresenter } from "./PresenterTools";

const a: Session = {
  session_id: "s-42",
  nonce: "secret-nonce",
  plan: [{ test: "pursuit", params: { duration_ms: 10000 } }, { test: "mirror_hand", params: { angle_deg: 45 } }],
  traps: [{ id: "ref_prefix", type: "reference_code", text: "Payment references start with RX-7Q4K.", placement: ["hidden_dom"] }],
};
const result: FinishResponse = {
  humanness: 0.08123,
  decision: "escalate",
  families: { motor: 0, physical: 0, behaviour: -1, env: -2, trap: -2 },
  reasons: ["Browser: automation flag set (webdriver)"],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PresenterTools", () => {
  it("isPresenter reads ?presenter=1 only", () => {
    expect(isPresenter("?presenter=1")).toBe(true);
    expect(isPresenter("?presenter=0")).toBe(false);
    expect(isPresenter("")).toBe(false);
  });

  it("the decision record holds the verdict, the plan and what was sent, never the nonce or the traps", () => {
    const r = buildDecisionRecord(a, result, new Date("2026-12-06T10:00:00Z"));
    expect(r).toEqual({
      session_id: "s-42",
      recorded_at: "2026-12-06T10:00:00.000Z",
      risk: "high",
      decision: "escalate",
      humanness: 0.081,
      families: result.families,
      reasons: result.reasons,
      tests_planned: ["pursuit", "mirror_hand"],
      tests_completed: [],
      data_sent: "computed features, passive signals and the typed payment fields; no video, audio or face data",
    });
    expect(JSON.stringify(r)).not.toMatch(/secret-nonce|RX-7Q4K/);
  });

  it("the download is the same JSON the panel shows, named after the session", async () => {
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return "blob:x";
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("decision-s-42.json");
      expect(this.isConnected).toBe(true);
    });
    const record = buildDecisionRecord(a, result, new Date("2026-12-06T10:00:00Z"));
    render(<DecisionRecordPanel record={record} />);
    fireEvent.click(screen.getByRole("button", { name: "Download decision record (JSON)" }));
    expect(click).toHaveBeenCalledOnce();
    expect(await blob!.text()).toBe(screen.getByRole("region", { name: "Decision record" }).querySelector("pre")!.textContent);
  });
});
