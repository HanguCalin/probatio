"use client";

import { useEffect, useState } from "react";
import { finishSession, postSignals } from "@/lib/api/client";
import type { FinishResponse, Session } from "@/lib/api/types";
import { passiveFeatures, trapFields } from "@/lib/passive";

const DECISION: Record<FinishResponse["decision"], string> = {
  pass: "You're through",
  step_up: "One more step needed",
  escalate: "We couldn't confirm it was you",
};

/** End of /play: post /signals, then /finish, then show the score. */
export function ResultScreen({ session }: { session: Session }) {
  const [result, setResult] = useState<FinishResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await postSignals(session, passiveFeatures(), trapFields());
      } catch (err) {
        console.error(err); // the score still comes, without the passive layer
      }
      const r = await finishSession(session);
      if (!cancelled) setResult(r);
    })().catch((err) => {
      console.error(err);
      if (!cancelled) setFailed(true);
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
      <ul className="mt-3 list-disc pl-5 text-[15px] leading-snug">
        {result.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </div>
  );
}
