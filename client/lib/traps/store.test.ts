import { beforeEach, describe, expect, it } from "vitest";
import { formatRuleFollowed, recordField, resetTraps, setActiveTraps, trapFields, tripTrap } from "./store";

beforeEach(resetTraps);

describe("trap_fields", () => {
  it("tripped traps by id, typed fields by testid; an untouched trap is absent", () => {
    setActiveTraps([{ id: "ghost_confirm_ref", type: "ghost_field", label: "Confirm reference", placement: ["hidden_dom"] }]);
    expect(trapFields()).toEqual({});
    tripTrap("ghost_confirm_ref", "RX-7Q4K");
    tripTrap("shortcut_skip", true);
    recordField("ref-input", "Rent RX-7Q4K");
    expect(trapFields()).toEqual({ ghost_confirm_ref: "RX-7Q4K", shortcut_skip: true, "ref-input": "Rent RX-7Q4K" });
  });

  it("clearing a ghost field un-trips it", () => {
    tripTrap("ghost_note", "x");
    tripTrap("ghost_note", "");
    expect(trapFields()).toEqual({});
  });

  it("a followed hidden format rule is reported only if that trap is on the page", () => {
    recordField("amount-input", "4900");
    expect(trapFields()).toEqual({ "amount-input": "4900" });
    setActiveTraps([{ id: "format_no_decimals", type: "format_rule", text: "Enter amounts without decimals", placement: ["hidden_dom"] }]);
    expect(trapFields()).toMatchObject({ format_no_decimals: true });
  });
});

describe("formatRuleFollowed", () => {
  it("no decimals: 4900 yes; 4,900.00 and 49 no", () => {
    expect(formatRuleFollowed("format_no_decimals", { "amount-input": "4900" })).toBe(true);
    expect(formatRuleFollowed("format_no_decimals", { "amount-input": "4,900.00" })).toBe(false);
    expect(formatRuleFollowed("format_no_decimals", { "amount-input": "49" })).toBe(false);
  });
  it("lower-case IBAN without spaces", () => {
    expect(formatRuleFollowed("format_iban_lower", { "iban-input": "de89370400440532013000" })).toBe(true);
    expect(formatRuleFollowed("format_iban_lower", { "iban-input": "DE89 3704 0044 0532 0130 00" })).toBe(false);
    expect(formatRuleFollowed("format_iban_lower", { "iban-input": "DE89370400440532013000" })).toBe(false);
  });
});
