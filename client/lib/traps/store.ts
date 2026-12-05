// What the traps saw, for /signals `trap_fields` (contracts §1): under a trap id, a value only if it was
// tripped (ghost field's value, `true` for a clicked decoy or a followed hidden format rule); under a
// field data-testid, what was typed (the server scans those for canaries).
import type { Trap, TrapFields } from "@/lib/api/types";

let tripped: Record<string, string | boolean> = {};
let fields: Record<string, string> = {};
let active: Trap[] = [];

/** The traps on the current page (format rules are checked against the typed fields). */
export function setActiveTraps(traps: Trap[]) {
  active = traps;
}

export function tripTrap(id: string, value: string | boolean) {
  if (value === "" || value === false) delete tripped[id];
  else tripped[id] = value;
}

/** A real form field (e.g. "ref-input"): record what was typed. */
export function recordField(testid: string, value: string) {
  fields[testid] = value;
}

export function resetTraps() {
  tripped = {};
  fields = {};
  active = [];
}

/** Hidden format rules (contracts/traps.json): did the typed value follow the rule only the page code states? */
export function formatRuleFollowed(trapId: string, typed: Record<string, string>): boolean {
  if (trapId === "format_no_decimals") {
    const v = (typed["amount-input"] ?? "").trim();
    return /^\d{3,}$/.test(v); // "4900", not "4,900.00" or "49"
  }
  if (trapId === "format_iban_lower") {
    const v = typed["iban-input"] ?? "";
    return v.length >= 15 && v === v.toLowerCase() && /[a-z]/.test(v) && !/\s/.test(v);
  }
  return false;
}

/** The trap's visible copy: ghost fields come with a `label`, the rest with `text` (contracts §1). */
export function copyOf(t: Trap): string {
  return t.label ?? t.text ?? "";
}

/** A plain field name from the visible label ("Confirm reference" → "confirm-reference"): the trap id stays internal. */
export function fieldName(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "note";
}

/**
 * Ghost fields read from a submitted form, so a value set by script without input events counts too
 * (agents often set .value directly).
 */
export function readGhostFields(form: FormData, traps: readonly Trap[]) {
  for (const t of traps) {
    if (t.type !== "ghost_field") continue;
    const v = form.get(fieldName(copyOf(t)));
    if (typeof v === "string" && v.trim() !== "") tripTrap(t.id, v);
  }
}

export function trapFields(): TrapFields {
  const out: TrapFields = { ...fields, ...tripped };
  for (const t of active) {
    if (t.type === "format_rule" && formatRuleFollowed(t.id, fields)) out[t.id] = true;
  }
  return out;
}
