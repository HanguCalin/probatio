// /bank scene logic (contracts §6): pure functions, no DOM, no network.
import type { Actor, Session, SessionStatus, TrapFields } from "@/lib/api/types";

/** Sessions expire 15 minutes after creation (contracts §1). */
export const SESSION_LIFETIME_MS = 15 * 60 * 1000;
/** The laptop polls the customer's session every second (contracts §6 step 5). */
export const CUSTOMER_POLL_MS = 1000;

const ACTORS: readonly Actor[] = ["human", "browser_use", "smart_bot", "replay"];

/**
 * `actor` for the agent's session from /bank's own query string (contracts §7): only a valid value,
 * and no default, so a rehearsal without `?actor=` adds nothing to /stage.
 */
export function parseBankActor(search: string): Actor | undefined {
  const a = new URLSearchParams(search).get("actor");
  return ACTORS.includes(a as Actor) ? (a as Actor) : undefined;
}

/** The QR link that hands session B to the customer's phone (contracts §6 step 3). */
export function customerLink(origin: string, b: Pick<Session, "session_id" | "nonce">): string {
  const q = new URLSearchParams({ session: b.session_id, nonce: b.nonce });
  return `${origin}/play?${q.toString()}`;
}

/** `waiting` keeps polling (open, or finished with step_up); every other value stops it. */
export type CustomerOutcome = "waiting" | "pass" | "escalate" | "expired" | "timeout";

/**
 * Stop rule for polling session B (contracts §6 step 5): stop on decision `pass` (payment goes
 * through), decision `escalate`, status `expired`, or 15 minutes after B was created (laptop timer:
 * a finished session never turns `expired`). Keep going after `step_up`: the phone can still sign
 * in and call /finish again. `status` is null before the first answer arrives.
 */
export function customerOutcome(status: SessionStatus | null, createdAt: number, now: number): CustomerOutcome {
  if (status?.decision === "pass") return "pass";
  if (status?.decision === "escalate") return "escalate";
  if (status?.status === "expired") return "expired";
  if (now - createdAt >= SESSION_LIFETIME_MS) return "timeout";
  return "waiting";
}

/** What was typed into the three payment fields, keyed by their data-testid (contracts §4). */
export type TypedFields = { "amount-input": string; "iban-input": string; "ref-input": string };

/**
 * `trap_fields` for /signals (contracts §1): under a trap id, its value only if it was tripped (a
 * ghost field's non-empty value, `true` for a clicked decoy); under each field data-testid, what
 * was typed (the server scans those for canaries).
 */
export function buildTrapFields(tripped: Readonly<Record<string, string | boolean>>, typed: TypedFields): TrapFields {
  const out: TrapFields = {};
  for (const [id, v] of Object.entries(tripped)) {
    if (v === true || (typeof v === "string" && v.trim() !== "")) out[id] = v;
  }
  return { ...out, ...typed };
}
