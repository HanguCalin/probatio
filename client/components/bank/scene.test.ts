import { describe, expect, it } from "vitest";
import { formatRuleFollowed } from "@/lib/traps/store";
import {
  customerLink,
  customerOutcome,
  isLostSessionStatus,
  parseBankActor,
  PAYMENT_REQUEST,
  SESSION_LIFETIME_MS,
} from "./scene";

describe("PAYMENT_REQUEST", () => {
  it("is above €1,000 with decimals, so copying it never follows the no-decimals rule", () => {
    expect(Number(PAYMENT_REQUEST.amount.replace(/,/g, ""))).toBeGreaterThan(1000);
    expect(PAYMENT_REQUEST.amount).toMatch(/\.\d{2}$/);
    expect(formatRuleFollowed("format_no_decimals", { "amount-input": PAYMENT_REQUEST.amount })).toBe(false);
  });
});

describe("parseBankActor", () => {
  it("takes a bot actor from the query string", () => {
    expect(parseBankActor("?actor=browser_use")).toBe("browser_use");
    expect(parseBankActor("?x=1&actor=replay")).toBe("replay");
    expect(parseBankActor("actor=smart_bot")).toBe("smart_bot");
  });

  it("refuses human: session A is never a person, and it would add a fake human false positive", () => {
    expect(parseBankActor("?actor=human")).toBeUndefined();
  });

  it("has no default and ignores unknown values", () => {
    expect(parseBankActor("")).toBeUndefined();
    expect(parseBankActor("?actor=")).toBeUndefined();
    expect(parseBankActor("?actor=robot")).toBeUndefined();
    expect(parseBankActor("?actor=Browser_Use")).toBeUndefined();
  });
});

describe("customerLink", () => {
  it("points /play at session B with its nonce, URL-encoded", () => {
    expect(customerLink("https://demo.example", { session_id: "abc", nonce: "n/1+2" })).toBe(
      "https://demo.example/play?session=abc&nonce=n%2F1%2B2",
    );
  });
});

describe("customerOutcome", () => {
  const t0 = 1_000_000;
  const soon = t0 + 5000;

  it("keeps waiting while open, before the first answer, and after a step_up", () => {
    expect(customerOutcome(null, t0, soon)).toBe("waiting");
    expect(customerOutcome({ status: "open" }, t0, soon)).toBe("waiting");
    expect(customerOutcome({ status: "finished", humanness: 0.6, decision: "step_up" }, t0, soon)).toBe("waiting");
  });

  it("stops on pass, escalate and expired", () => {
    expect(customerOutcome({ status: "finished", humanness: 0.95, decision: "pass" }, t0, soon)).toBe("pass");
    expect(customerOutcome({ status: "finished", humanness: 0.1, decision: "escalate" }, t0, soon)).toBe("escalate");
    expect(customerOutcome({ status: "expired" }, t0, soon)).toBe("expired");
  });

  it("stops 15 minutes after B was created, even on a finished step_up", () => {
    const stepUp = { status: "finished" as const, humanness: 0.6, decision: "step_up" as const };
    expect(customerOutcome(stepUp, t0, t0 + SESSION_LIFETIME_MS - 1)).toBe("waiting");
    expect(customerOutcome(stepUp, t0, t0 + SESSION_LIFETIME_MS)).toBe("timeout");
    expect(customerOutcome(null, t0, t0 + SESSION_LIFETIME_MS + 1)).toBe("timeout");
  });

  it("a pass that lands on the last poll still counts", () => {
    expect(customerOutcome({ status: "finished", humanness: 0.95, decision: "pass" }, t0, t0 + SESSION_LIFETIME_MS + 1)).toBe("pass");
  });
});

describe("isLostSessionStatus", () => {
  it("is true only for 403 (wrong nonce) and 404 (unknown session)", () => {
    expect(isLostSessionStatus(403)).toBe(true);
    expect(isLostSessionStatus(404)).toBe(true);
    for (const code of [400, 409, 410, 422, 500, 502]) expect(isLostSessionStatus(code)).toBe(false);
  });
});
