"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, finishSession, postSignals } from "@/lib/api/client";
import type { FinishResponse, Session } from "@/lib/api/types";
import { passiveFeatures, trapFields } from "@/lib/passive";
import { passkeysSupported, runPasskey, saveCredential } from "@/lib/passkey";
import { Radar } from "@/components/stage/Radar";
import { PasskeyStep, primary, secondary } from "./PasskeyStep";

const DECISION: Record<FinishResponse["decision"], string> = {
  pass: "You're through",
  step_up: "One more step needed",
  escalate: "We couldn't confirm it was you",
};

const PAYMENT_DECISION: Record<FinishResponse["decision"], string> = {
  ...DECISION,
  pass: "Payment confirmed",
};

/**
 * End of /play: post /signals, then /finish, then show the score.
 * `confirmFirst` (the bank's session B on the phone, contracts §6 step 4): a passkey sign-in comes
 * between /signals and the first /finish, because a high-risk session passes only with one. Cancelling
 * or having no passkey still finishes (the result is then a step-up, never a block).
 * `resumed`: session B already finished with a step-up (the phone reloaded or scanned again). Signals are
 * closed, so it only calls /finish again (same inputs, same answer; a 410 shows the timed-out screen)
 * to show the result with the passkey sign-in on it.
 */
export function ResultScreen({
  session,
  onExpired,
  confirmFirst = false,
  resumed = false,
}: {
  session: Session;
  onExpired?: () => void;
  confirmFirst?: boolean;
  resumed?: boolean;
}) {
  const [result, setResult] = useState<FinishResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [confirmFailed, setConfirmFailed] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  // A ref, so a new callback each render doesn't re-run the effect (that would post /finish again).
  const expiredRef = useRef(onExpired);
  useEffect(() => {
    expiredRef.current = onExpired;
  });
  const finishing = useRef(false);
  // The tests' buttons are gone by now: put focus on the sign-in, so keyboard and screen-reader
  // users land on the confirm step instead of <body>.
  const confirmBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) confirmBtn.current?.focus();
  }, [confirming]);

  /** The first /finish: once per session, whichever path gets here first. */
  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setConfirming(false);
    try {
      setResult(await finishSession(session));
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.expired && expiredRef.current) expiredRef.current();
      else setFailed(true);
    }
  }, [session]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!resumed) {
        try {
          await postSignals(session, passiveFeatures(), trapFields());
        } catch (err) {
          console.error(err); // the score still comes, without the passive layer
        }
      }
      if (cancelled) return; // StrictMode's double run: only one /finish
      if (confirmFirst && !resumed && passkeysSupported()) setConfirming(true);
      else void finish();
    })();
    return () => {
      cancelled = true;
    };
  }, [session, confirmFirst, resumed, finish]);

  async function signIn() {
    setWorking(true);
    setConfirmFailed(false);
    try {
      const v = await runPasskey("auth", session);
      saveCredential(v.credential_id);
      setSignedIn(true);
    } catch (err) {
      console.warn(err);
      setWorking(false);
      if (err instanceof ApiError && err.expired && expiredRef.current) return expiredRef.current();
      setConfirmFailed(true);
      return;
    }
    await finish();
    setWorking(false);
  }

  if (failed && confirmFirst) {
    // The bank phone has no "Run the check again" (B is the laptop's session): retry /finish instead.
    // A sign-in that already went through still counts: the server recorded it on the session.
    return (
      <div className="mt-5 flex flex-col gap-3" role="status">
        <p className="text-[17px]">We couldn&apos;t reach the bank to finish the payment check. Check the connection, then try again.</p>
        <button
          type="button"
          className={primary}
          onClick={() => {
            finishing.current = false;
            setFailed(false);
            void finish();
          }}
        >
          <span>Try again</span>
        </button>
      </div>
    );
  }
  if (failed) return <p className="mt-5 text-[17px]" role="status">We couldn&apos;t get your score. Run the check again.</p>;

  if (confirming) {
    return (
      <div className="mt-5 flex flex-col gap-3 border-2 border-graphite bg-panel px-4 py-4" aria-live="polite">
        <p className="text-[24px] leading-tight font-extrabold">Confirm the payment</p>
        <p className="text-[17px] leading-snug">Use the passkey saved on this phone, with your face, fingerprint or screen lock.</p>
        {confirmFailed && (
          <p className="text-[16px] leading-snug">
            The passkey didn&apos;t go through. Try again, or continue without it: the payment then needs one more step.
          </p>
        )}
        <button ref={confirmBtn} type="button" data-testid="passkey-btn" className={primary} onClick={signIn} disabled={working} aria-busy={working || undefined}>
          <span>{working ? "Waiting for your passkey…" : confirmFailed ? "Try the passkey again" : "Confirm with passkey"}</span>
        </button>
        <button type="button" className={secondary} onClick={() => void finish()} disabled={working}>
          Continue without a passkey
        </button>
      </div>
    );
  }

  if (!result) return <p className="mt-5 text-[17px]" role="status">Working out your score…</p>;
  return (
    <div data-testid="result-card" className="mt-5 border-2 border-graphite bg-panel px-4 py-4">
      <p className="text-[28px] font-extrabold tabular-nums">{Math.round(result.humanness * 100)}% human</p>
      <p className="mt-1 text-[17px] font-semibold">{(confirmFirst ? PAYMENT_DECISION : DECISION)[result.decision]}</p>
      {confirmFirst && (
        <p className="mt-1 text-[15px] leading-snug">
          {result.decision === "step_up" && !passkeysSupported()
            ? "This phone can't use a passkey here, so the payment needs another way to confirm. The laptop shows what happens next."
            : "The laptop shows the outcome too."}
        </p>
      )}
      <div className="mt-3 flex justify-center text-graphite">
        <Radar families={result.families} size={220} label="Your result" />
      </div>
      <ul className="mt-3 list-disc pl-5 text-[15px] leading-snug">
        {result.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <PasskeyStep
        session={session}
        result={result}
        signedIn={signedIn}
        onUpdated={setResult}
        onExpired={() => expiredRef.current?.()}
      />
    </div>
  );
}
