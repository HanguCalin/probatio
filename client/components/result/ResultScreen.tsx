"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, finishSession, postSignals } from "@/lib/api/client";
import type { FinishResponse, Session } from "@/lib/api/types";
import { passiveFeatures, trapFields } from "@/lib/passive";
import { Radar } from "@/components/stage/Radar";
import { PasskeyStep } from "./PasskeyStep";

const DECISION: Record<FinishResponse["decision"], string> = {
  pass: "You're through",
  step_up: "One more step needed",
  escalate: "We couldn't confirm it was you",
};

/** End of /play: post /signals, then /finish, then show the score. */
export function ResultScreen({ session, onExpired }: { session: Session; onExpired?: () => void }) {
  const [result, setResult] = useState<FinishResponse | null>(null);
  const [failed, setFailed] = useState(false);
  // A ref, so a new callback each render doesn't re-run the effect (that would post /finish again).
  const expiredRef = useRef(onExpired);
  useEffect(() => {
    expiredRef.current = onExpired;
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await postSignals(session, passiveFeatures(), trapFields());
      } catch (err) {
        console.error(err); // the score still comes, without the passive layer
      }
      if (cancelled) return; // StrictMode's double run: only one /finish
      const r = await finishSession(session);
      if (!cancelled) setResult(r);
    })().catch((err) => {
      console.error(err);
      if (cancelled) return;
      if (err instanceof ApiError && err.expired && expiredRef.current) expiredRef.current();
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  if (failed) return <p className="mt-5 text-[17px]" role="status">We couldn&apos;t get your score. Run the check again.</p>;
  if (!result) return <p className="mt-5 text-[17px]" role="status">Working out your score…</p>;
  return (
    <div data-testid="result-card" className="mt-5 border-2 border-graphite bg-panel px-4 py-4">
      <p className="text-[28px] font-extrabold tabular-nums">{Math.round(result.humanness * 100)}% human</p>
      <p className="mt-1 text-[17px] font-semibold">{DECISION[result.decision]}</p>
      <div className="mt-3 flex justify-center text-graphite">
        <Radar families={result.families} size={220} label="Your result" />
      </div>
      <ul className="mt-3 list-disc pl-5 text-[15px] leading-snug">
        {result.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <PasskeyStep session={session} result={result} onUpdated={setResult} onExpired={() => expiredRef.current?.()} />
    </div>
  );
}
