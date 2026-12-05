"use client";

import { useState } from "react";
import { finishSession } from "@/lib/api/client";
import type { FinishResponse, Session } from "@/lib/api/types";
import { passkeysSupported, runPasskey, saveCredential, savedCredential } from "@/lib/passkey";

type State = "idle" | "working" | "no_passkey" | "saved" | "error";

const primary =
  "on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px disabled:cursor-wait disabled:opacity-70";
const secondary =
  "min-h-14 w-full rounded-[10px] border-2 border-graphite px-6 py-2.5 text-[18px] leading-tight font-semibold transition-colors duration-150 hover:bg-panel disabled:cursor-wait disabled:opacity-70";

/**
 * The passkey step after /finish (contracts §1). A step-up can be confirmed with a passkey this device
 * registered in an earlier check: sign in, then /finish again for the updated decision. A device
 * without one can save one now; it confirms the next check, not this one. Cancelling is never a block.
 */
export function PasskeyStep({
  session,
  result,
  onUpdated,
}: {
  session: Session;
  result: FinishResponse;
  onUpdated: (r: FinishResponse) => void;
}) {
  const [state, setState] = useState<State>("idle");
  if (!passkeysSupported() || result.decision === "escalate") return null;

  async function signIn() {
    setState("working");
    try {
      const v = await runPasskey("auth", session);
      saveCredential(v.credential_id);
      onUpdated(await finishSession(session));
      setState("idle");
    } catch (err) {
      console.warn(err);
      setState("no_passkey");
    }
  }

  async function register() {
    setState("working");
    try {
      const v = await runPasskey("register", session);
      saveCredential(v.credential_id);
      setState("saved");
    } catch (err) {
      console.warn(err);
      setState("error");
    }
  }

  const busy = state === "working";
  const offerSave = result.decision === "pass" ? !savedCredential() : state === "no_passkey" || state === "error";

  return (
    <div className="mt-4 flex flex-col gap-3" aria-live="polite">
      {result.decision === "step_up" && state !== "no_passkey" && state !== "saved" && state !== "error" && (
        <button type="button" data-testid="passkey-btn" className={primary} onClick={signIn} disabled={busy} aria-busy={busy || undefined}>
          <span>{busy ? "Waiting for your passkey…" : "Confirm with passkey"}</span>
        </button>
      )}
      {state === "no_passkey" && (
        <p className="text-[16px] leading-snug">That didn&apos;t work. If this device has no passkey for this site yet, save one now: it confirms your next check.</p>
      )}
      {state === "error" && <p className="text-[16px] leading-snug">The passkey wasn&apos;t saved. You can try again.</p>}
      {state === "saved" && <p className="text-[16px] leading-snug">Passkey saved. Next time it confirms the check in one tap.</p>}
      {offerSave && state !== "saved" && (
        <button type="button" className={secondary} onClick={register} disabled={busy}>
          {result.decision === "pass" ? "Save a passkey for next time" : "Save a passkey on this device"}
        </button>
      )}
    </div>
  );
}
