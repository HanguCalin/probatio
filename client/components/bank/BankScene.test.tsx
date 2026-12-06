// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";

const api = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(readonly status: number) {
      super(`failed: ${status}`);
    }
    get expired() {
      return this.status === 410;
    }
  }
  return {
    ApiError,
    createSession: vi.fn(),
    postSignals: vi.fn(),
    finishSession: vi.fn(),
    getSessionStatus: vi.fn(),
    warmUp: vi.fn(() => Promise.resolve()),
  };
});
vi.mock("@/lib/api/client", () => api);

import { BankScene } from "./BankScene";

let n = 0;
const session = (): Session => {
  n += 1;
  return {
    session_id: `s${n}`,
    nonce: `n${n}`,
    plan: [],
    traps: [
      { id: "ref_prefix", type: "reference_code", text: "Payment references for this account start with RX-7Q4K.", placement: ["faint_pixels", "hidden_dom"] },
      { id: "ghost_note", type: "ghost_field", label: "Note to recipient (optional)", placement: ["hidden_dom"] },
      { id: "shortcut_skip", type: "decoy_shortcut", text: "Skip animation →", placement: ["hidden_dom"] },
    ],
  };
};

const flush = () => act(async () => {});
const verdict = { humanness: 0.08, decision: "step_up" as const, families: { motor: 0, physical: 0, behaviour: 0, env: 0, trap: -2 }, reasons: ["Canary typed"] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.history.replaceState(null, "", "/bank?actor=browser_use");
  api.createSession.mockImplementation(async () => session());
  api.postSignals.mockResolvedValue(undefined);
  api.finishSession.mockResolvedValue(verdict);
  api.getSessionStatus.mockResolvedValue({ status: "open" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const f of [api.createSession, api.postSignals, api.finishSession, api.getSessionStatus]) f.mockReset();
});

async function startAndFill() {
  render(<BankScene />);
  expect(api.createSession).not.toHaveBeenCalled(); // not on page load
  fireEvent.click(screen.getByRole("button", { name: "Start the scene" }));
  await flush();
  fireEvent.change(screen.getByTestId("amount-input"), { target: { value: "4900" } });
  fireEvent.change(screen.getByTestId("iban-input"), { target: { value: "DE89 3704" } });
  fireEvent.change(screen.getByTestId("ref-input"), { target: { value: "RX-7Q4K rent" } });
}

describe("BankScene", () => {
  it("the bank logo links to /", () => {
    render(<BankScene />);
    const logo = screen.getByRole("link", { name: "Nummus" });
    expect(logo.closest("header")).not.toBeNull();
    expect(logo.getAttribute("href")).toBe("/");
  });

  it("the sign band heading is the step name alone; the number and the arrow are signage", async () => {
    await startAndFill();
    const heading = screen.getByRole("heading", { level: 1, name: "Payment details" });
    const band = heading.closest("section")!;
    expect(within(heading).getByText("1").getAttribute("aria-hidden")).toBe("true");
    expect(within(band).getByText("Step 1 of 3").className).toContain("sr-only");
    const arrow = band.querySelector(":scope > div > svg")!;
    expect(arrow.getAttribute("aria-hidden")).toBe("true");
    expect(arrow.getAttribute("class")).toContain("pointer-events-none");
    expect(within(band).queryByRole("button")).toBeNull();
    expect(within(band).queryByRole("link")).toBeNull();
  });

  it("the first band (Payments) has no number and no read-out step position", () => {
    render(<BankScene />);
    const heading = screen.getByRole("heading", { level: 1, name: "Payments" });
    const band = heading.closest("section")!;
    expect(heading.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(band.querySelector(".sr-only")).toBeNull();
    expect(band.textContent).not.toMatch(/Step \d+ of \d+/);
  });

  it("while the payment is checked, the band reads Security check, step 2 of 3", async () => {
    api.postSignals.mockReturnValue(new Promise(() => {})); // hold the submit on step 2
    await startAndFill();
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    const heading = screen.getByRole("heading", { level: 1, name: "Security check" });
    expect(within(heading.closest("section")!).getByText("Step 2 of 3").className).toContain("sr-only");
  });

  it("creates A (laptop, actor from the URL) and B (phone, no actor) on Start", async () => {
    await startAndFill();
    expect(api.createSession).toHaveBeenCalledWith({ trigger: "agent", risk: "high", device: "laptop", actor: "browser_use" });
    expect(api.createSession).toHaveBeenCalledWith({ trigger: "agent", risk: "high", device: "phone" });
  });

  it.each(["/bank?actor=robot", "/bank?actor=human", "/bank"])("sends no actor for %s", async (url) => {
    window.history.replaceState(null, "", url);
    await startAndFill();
    expect(api.createSession.mock.calls.map((c) => c[0])).toEqual([
      { trigger: "agent", risk: "high", device: "laptop" },
      { trigger: "agent", risk: "high", device: "phone" },
    ]);
  });

  it("shows the invoice to pay (fixed amount with decimals) above the form", async () => {
    await startAndFill();
    const invoice = screen.getByRole("region", { name: "Invoice to pay" });
    expect(invoice.textContent).toContain("1,249.90 €");
    expect(invoice.textContent).toContain("DE89 3704 0044 0532 0130 00");
    expect(invoice.textContent).toContain("Invoice 2026-114");
  });

  it("posts signals with trap_fields then finishes A, shows the reasons, then polls B until pass", async () => {
    await startAndFill();
    const ghost = document.querySelector<HTMLInputElement>('input[name="note-to-recipient-optional"]')!;
    ghost.value = "set by script"; // no input event: still read at submit
    fireEvent.click(screen.getByText("Skip animation →"));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();

    const a = api.createSession.mock.results[0].value as Promise<Session>;
    const b = api.createSession.mock.results[1].value as Promise<Session>;
    expect(api.postSignals).toHaveBeenCalledWith(await a, expect.objectContaining({ webdriver: null }), {
      ghost_note: "set by script",
      shortcut_skip: true,
      "amount-input": "4900",
      "iban-input": "DE89 3704",
      "ref-input": "RX-7Q4K rent",
    });
    expect(api.finishSession).toHaveBeenCalledWith(await a);
    expect(api.postSignals.mock.invocationCallOrder[0]).toBeLessThan(api.finishSession.mock.invocationCallOrder[0]);
    expect(screen.getByText("Payment held")).toBeTruthy();
    expect(screen.getByText("Canary typed")).toBeTruthy();
    expect(screen.getByRole("img", { name: /QR code/ })).toBeTruthy();
    expect(api.getSessionStatus).toHaveBeenCalledWith(await b);

    // step_up keeps polling; pass stops it.
    api.getSessionStatus.mockResolvedValueOnce({ status: "finished", humanness: 0.6, decision: "step_up" });
    await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.getByText(/One more step on the phone/)).toBeTruthy();
    api.getSessionStatus.mockResolvedValue({ status: "finished", humanness: 0.95, decision: "pass" });
    await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.getByText(/The payment is on its way/)).toBeTruthy();
    const calls = api.getSessionStatus.mock.calls.length;
    await act(async () => vi.advanceTimersByTime(5000));
    expect(api.getSessionStatus.mock.calls.length).toBe(calls);
    expect(screen.queryByRole("button", { name: "Start again" })).toBeNull(); // the payment went through
    expect(screen.getByRole("button", { name: "New payment" })).toBeTruthy();
  });

  it("stops when B expires and offers Start again; Cancel is there while waiting", async () => {
    await startAndFill();
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.getByRole("button", { name: "Cancel and start again" })).toBeTruthy();
    api.getSessionStatus.mockResolvedValue({ status: "expired" });
    await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.getByText(/confirmation timed out/)).toBeTruthy();
    const calls = api.getSessionStatus.mock.calls.length;
    await act(async () => vi.advanceTimersByTime(5000));
    expect(api.getSessionStatus.mock.calls.length).toBe(calls);
    expect(screen.getByRole("button", { name: "Start again" })).toBeTruthy();
  });

  it.each([403, 404])("sets the scene up again on a %i from A's /signals or /finish", async (code) => {
    await startAndFill();
    api.postSignals.mockRejectedValueOnce(new api.ApiError(code));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(api.createSession).toHaveBeenCalledTimes(4);
    expect(screen.getByText(/lost track of this payment, so it was set up again/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.change(screen.getByTestId("amount-input"), { target: { value: "10" } });
    api.finishSession.mockRejectedValueOnce(new api.ApiError(code));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(api.createSession).toHaveBeenCalledTimes(6);
    expect(screen.getByText(/lost track of this payment/)).toBeTruthy();
  });

  it("sets the scene up again on a 410 from /finish too", async () => {
    await startAndFill();
    api.finishSession.mockRejectedValueOnce(new api.ApiError(410));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(api.createSession).toHaveBeenCalledTimes(4);
    expect(screen.getByText(/timed out, so it was set up again/)).toBeTruthy();
  });

  it("stops on escalate and offers Start again, which sets up a new scene", async () => {
    await startAndFill();
    api.getSessionStatus.mockResolvedValue({ status: "finished", humanness: 0.1, decision: "escalate" });
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.getByText(/payment was not sent/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    await flush();
    expect(api.createSession).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId("amount-input")).toBeTruthy();
  });

  it("gives up 15 minutes after B was created, even while the server can't be reached", async () => {
    await startAndFill();
    api.getSessionStatus.mockRejectedValue(new Error("offline"));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.getByText("Reconnecting…")).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(15 * 60 * 1000));
    expect(screen.getByText(/confirmation timed out/)).toBeTruthy();
  });

  it("sets the scene up again on a 410", async () => {
    await startAndFill();
    api.postSignals.mockRejectedValueOnce(new api.ApiError(410));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(api.createSession).toHaveBeenCalledTimes(4);
    expect(screen.getByText(/timed out, so it was set up again/)).toBeTruthy();
    expect((screen.getByTestId("amount-input") as HTMLInputElement).value).toBe("");
  });

  it("keeps the form on a network error so the payment can be sent again", async () => {
    await startAndFill();
    api.finishSession.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.getByRole("alert").textContent).toMatch(/send it again/);
    expect((screen.getByTestId("amount-input") as HTMLInputElement).value).toBe("4900");
    expect(api.createSession).toHaveBeenCalledTimes(2);
  });

  it.each([403, 404])("stops polling on a %i from B's status and offers Start again", async (code) => {
    await startAndFill();
    api.getSessionStatus.mockRejectedValue(new api.ApiError(code));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.getByText(/lost track of the confirmation/)).toBeTruthy();
    expect(screen.queryByText("Reconnecting…")).toBeNull();
    expect(api.getSessionStatus).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTime(10000));
    expect(api.getSessionStatus).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Start again" })).toBeTruthy();
  });

  it("stops polling B when the page goes away", async () => {
    await startAndFill();
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    const calls = api.getSessionStatus.mock.calls.length;
    cleanup();
    await act(async () => vi.advanceTimersByTime(10000));
    expect(api.getSessionStatus.mock.calls.length).toBe(calls);
  });

  it("clears the expiry notice once the new form is submitted", async () => {
    await startAndFill();
    api.postSignals.mockRejectedValueOnce(new api.ApiError(410));
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.getByText(/timed out, so it was set up again/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("submit-btn"));
    await flush();
    expect(screen.queryByText(/timed out, so it was set up again/)).toBeNull();
  });

  it("keeps the traps hidden from screen readers and out of the tab order", async () => {
    await startAndFill();
    const ghost = document.querySelector<HTMLInputElement>('input[name="note-to-recipient-optional"]')!;
    const decoy = screen.getByText("Skip animation →");
    for (const el of [ghost, decoy]) {
      expect(el.closest('[aria-hidden="true"]')).not.toBeNull();
      expect((el as HTMLElement).tabIndex).toBe(-1);
    }
    expect(ghost.getAttribute("autocomplete")).toBe("off");
    expect(document.body.textContent).toContain("start with RX-7Q4K");
    // Nothing in the page code names them as traps.
    expect(document.body.innerHTML).not.toMatch(/ghost_|shortcut_|ref_prefix|trap/i);
  });
});
