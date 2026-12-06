"use client";

import { useState } from "react";
import { ApiError, finishSession } from "@/lib/api/client";
import type { FinishResponse, Session } from "@/lib/api/types";
import { passkeysSupported, runPasskey, saveCredential, savedCredential } from "@/lib/passkey";

/** What the last action ended in. */
type Outcome = "idle" | "signed_in" | "cancelled" | "update_error" | "saved" | "save_error";

export const primary =
  "on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px disabled:cursor-wait disabled:opacity-70";
export const secondary =
  "min-h-14 w-full rounded-[10px] border-2 border-graphite bg-floor px-6 py-2.5 text-[18px] leading-tight font-semibold transition-colors duration-150 hover:bg-panel disabled:cursor-wait disabled:opacity-70";

const MESSAGES: Partial<Record<Outcome, string>> = {
  cancelled: "The passkey didn't go through. Try again, or if this device has no passkey for this site yet, save one now: it confirms your next check.",
  update_error: "Your passkey worked, but we couldn't update your result. Try again.",
  saved: "Passkey saved. Next time it confirms the check in one tap.",
  save_error: "The passkey wasn't saved. You can try again.",
};

/**
 * Whether the server counted the sign-in on a step-up. Only its answer knows: a passkey saved after the
 * session started signs in fine but confirms nothing (server/passkeys.py). The reason server/scoring.py
 * gives for a counted sign-in says so; if that wording changes, the screen shows the neutral message,
 * never a false "confirmed".
 */
const passkeyCounted = (r: FinishResponse) => r.reasons.some((x) => /passkey confirmed/i.test(x));
/** The server's reason when a high-risk check still wants an earlier passkey (same fail-safe idea). */
const needsEarlierPasskey = (r: FinishResponse) => r.reasons.some((x) => /registered earlier/i.test(x));

function signedInMessage(r: FinishResponse): string {
  if (passkeyCounted(r)) return "Passkey confirmed. This check still needs a lower limit.";
  const base = "Your passkey went through, but the result is still one more step: the reasons above say why.";
  return needsEarlierPasskey(r) ? `${base} Only a passkey this device saved before the check started can confirm it.` : base;
}

/**
 * The passkey step after /finish (contracts §1). A step-up can be confirmed with a passkey this device
 * registered in an earlier check: sign in, then /finish again for the updated decision (the server may
 * keep step_up with a lower limit). A device without one can save one; it confirms the next check,
 * not this one. Cancelling is never a block. `signedIn`: the bank phone already signed in before its
 * first /finish (ResultScreen `confirmFirst`), so a step-up shows that instead of asking again.
 */
export function PasskeyStep({
  session,
  result,
  onUpdated,
  onExpired,
  signedIn = false,
}: {
  session: Session;
  result: FinishResponse;
  signedIn?: boolean;
  onUpdated: (r: FinishResponse) => void;
  onExpired?: () => void;
}) {
  const [working, setWorking] = useState<"auth" | "register" | "finish" | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(signedIn && result.decision === "step_up" ? "signed_in" : "idle");
  if (!passkeysSupported() || result.decision === "escalate") return null;

  // A session past its 15 minutes (410) gets the timed-out screen, not a retry that can never work.
  const expired = (err: unknown) => err instanceof ApiError && err.expired && !!onExpired;

  async function refresh() {
    setWorking("finish");
    try {
      const r = await finishSession(session);
      onUpdated(r);
      setOutcome(r.decision === "step_up" ? "signed_in" : "idle");
    } catch (err) {
      console.warn(err);
      if (expired(err)) onExpired!();
      else setOutcome("update_error");
    } finally {
      setWorking(null);
    }
  }

  async function signIn() {
    setWorking("auth");
    try {
      const v = await runPasskey("auth", session);
      saveCredential(v.credential_id);
    } catch (err) {
      console.warn(err);
      setWorking(null);
      if (expired(err)) return onExpired!();
      setOutcome("cancelled");
      return;
    }
    await refresh();
  }

  async function register() {
    setWorking("register");
    try {
      const v = await runPasskey("register", session);
      saveCredential(v.credential_id);
      setOutcome("saved");
    } catch (err) {
      console.warn(err);
      if (expired(err)) onExpired!();
      else setOutcome("save_error");
    } finally {
      setWorking(null);
    }
  }

  const stepUp = result.decision === "step_up";
  // A passkey saved in this session can't confirm it (the server only counts one registered before),
  // so after "saved" the sign-in isn't offered again.
  const showSignIn = stepUp && outcome !== "signed_in" && outcome !== "update_error" && outcome !== "saved";
  const showSave =
    outcome !== "saved" && (stepUp ? outcome === "cancelled" || outcome === "save_error" : !savedCredential());
  const message =
    outcome === "signed_in" ? signedInMessage(result) : MESSAGES[outcome];

  return (
    <div className="mt-4 flex flex-col gap-3" aria-live="polite">
      {message && <p className="text-[16px] leading-snug">{message}</p>}
      {showSignIn && (
        <button type="button" data-testid="passkey-btn" className={primary} onClick={signIn} disabled={working !== null} aria-busy={working === "auth" || undefined}>
          <span>
            {working === "auth" ? "Waiting for your passkey…" : outcome === "cancelled" ? "Try the passkey again" : "Confirm with passkey"}
          </span>
        </button>
      )}
      {outcome === "update_error" && (
        <button type="button" className={primary} onClick={refresh} disabled={working !== null}>
          <span>{working === "finish" ? "Updating…" : "Update my result"}</span>
        </button>
      )}
      {showSave && (
        <button type="button" className={secondary} onClick={register} disabled={working !== null} aria-busy={working === "register" || undefined}>
          {working === "register" ? "Saving your passkey…" : stepUp ? "Save a passkey on this device" : "Save a passkey for next time"}
        </button>
      )}
    </div>
  );
}
