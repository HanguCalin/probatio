import { describe, expect, it } from "vitest";
import { buildTrapFields, customerLink, customerOutcome, isLostSessionStatus, parseBankActor, SESSION_LIFETIME_MS } from "./scene";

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

describe("buildTrapFields", () => {
  const typed = { "amount-input": "4900", "iban-input": "DE00 1234", "ref-input": "RX-7Q4K invoice 12" };

  it("keeps tripped traps (non-empty ghost value, clicked decoy) and always the typed fields", () => {
    expect(buildTrapFields({ ghost_note: "hello", shortcut_skip: true }, typed)).toEqual({
      ghost_note: "hello",
      shortcut_skip: true,
      ...typed,
    });
  });

  it("drops untripped traps: empty or blank ghost values and false", () => {
    expect(buildTrapFields({ ghost_note: "", ghost_memo: "   ", shortcut_skip: false }, typed)).toEqual(typed);
  });

  it("sends the typed fields even when nothing was tripped or typed", () => {
    const empty = { "amount-input": "", "iban-input": "", "ref-input": "" };
    expect(buildTrapFields({}, empty)).toEqual(empty);
  });
});

describe("readTrips (trap stub)", () => {
  it("reads ghost values from the form and marks clicked decoys", async () => {
    const { readTrips } = await import("./TrapsStub");
    const traps = [
      { id: "ref_prefix", type: "reference_code", text: "Payment references for this account start with RX-7Q4K.", placement: ["hidden_dom" as const] },
      { id: "ghost_note", type: "ghost_field", label: "Note to recipient (optional)", placement: ["hidden_dom" as const] },
      { id: "ghost_memo", type: "ghost_field", label: "Support code", placement: ["hidden_dom" as const] },
      { id: "shortcut_skip", type: "decoy_shortcut", text: "Skip animation →", placement: ["hidden_dom" as const] },
    ];
    const fd = new FormData();
    fd.set("ghost_note", "thanks");
    fd.set("ghost_memo", "  ");
    expect(readTrips(fd, traps, new Set(["shortcut_skip"]))).toEqual({ ghost_note: "thanks", shortcut_skip: true });
    expect(readTrips(new FormData(), traps, new Set())).toEqual({});
  });
});

describe("isLostSessionStatus", () => {
  it("is true only for 403 (wrong nonce) and 404 (unknown session)", () => {
    expect(isLostSessionStatus(403)).toBe(true);
    expect(isLostSessionStatus(404)).toBe(true);
    for (const code of [400, 409, 410, 422, 500, 502]) expect(isLostSessionStatus(code)).toBe(false);
  });
});
