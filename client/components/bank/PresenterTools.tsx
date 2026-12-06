"use client";

import { setXray } from "@/components/traps/useXray";
import type { FinishResponse, Session } from "@/lib/api/types";

// Tools for whoever presents /bank on stage. None of them is in the page before the agent submits,
// unless the URL has ?presenter=1: an agent reading the page code must not learn what the page checks.

export function isPresenter(search: string): boolean {
  return new URLSearchParams(search).get("presenter") === "1";
}

/** X-ray on/off, the same state as Alt+Shift+X and ?xray=1. */
export function XrayToggle({ on }: { on: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => setXray(!on)}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-[10px] border-2 border-graphite px-3 text-[15px] font-semibold ${on ? "on-graphite bg-graphite text-panel" : "bg-panel"}`}
    >
      X-ray<span aria-hidden="true">: {on ? "On" : "Off"}</span>
    </button>
  );
}

export type DecisionRecord = {
  session_id: string;
  recorded_at: string;
  risk: "high";
  decision: FinishResponse["decision"];
  humanness: number;
  families: FinishResponse["families"];
  reasons: string[];
  tests_planned: string[];
  tests_completed: string[];
  data_sent: string;
};

/**
 * The record of one bank-scene check, from what the page already holds. The agent's session posts its
 * passive signals and finishes without running a live test, so tests_completed is empty here.
 */
export function buildDecisionRecord(a: Session, result: FinishResponse, recordedAt: Date): DecisionRecord {
  return {
    session_id: a.session_id,
    recorded_at: recordedAt.toISOString(),
    risk: "high",
    decision: result.decision,
    humanness: Math.round(result.humanness * 1000) / 1000,
    families: result.families,
    reasons: [...result.reasons],
    tests_planned: a.plan.map((p) => p.test),
    tests_completed: [],
    data_sent: "computed features, passive signals and the typed payment fields; no video, audio or face data",
  };
}

export function DecisionRecordPanel({ record }: { record: DecisionRecord }) {
  const json = JSON.stringify(record, null, 2);
  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `decision-${record.session_id}.json`;
    document.body.append(link); // Safari and older Firefox only download from an attached link
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return (
    <section aria-labelledby="record-title" className="mt-6 border-2 border-graphite bg-panel px-4 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="record-title" className="text-[18px] font-semibold">
          Decision record
        </h2>
        <button type="button" onClick={download} className="min-h-11 rounded-[10px] border-2 border-graphite px-4 text-[16px] font-semibold hover:bg-floor">
          Download decision record (JSON)
        </button>
      </div>
      <p className="mt-1 text-[16px] text-muted">
        What the bank keeps for this check: the decision, the evidence behind it, and what left the device. Nothing is
        blocked automatically: a held payment is confirmed by the customer on their phone or reviewed by a person.
      </p>
      <pre className="mt-3 overflow-x-auto bg-floor px-3 py-2 text-[15px] leading-snug tabular-nums">{json}</pre>
    </section>
  );
}

const SNIPPET = `POST /sessions  { trigger, risk: "high", device }
  → { session_id, nonce, plan, … }
… the browser runs the planned checks on the device and posts features only …
POST /sessions/{id}/finish  { nonce }
  → { humanness, decision, families, reasons }
GET  /sessions/{id}?nonce=…
  → { status, humanness?, decision? }`;

export function IntegrationPanel() {
  return (
    <details className="mt-6 border-2 border-graphite bg-panel px-4 py-3">
      <summary className="min-h-11 cursor-pointer text-[18px] font-semibold leading-[2.75rem]">How a bank plugs this in</summary>
      <p className="mt-2 text-[15px] leading-relaxed">
        Three calls around the payment step. A high-risk payment asks for a check; the bank reads the decision and the
        reasons, and holds or sends the payment.
      </p>
      <pre className="mt-3 overflow-x-auto bg-floor px-3 py-2 text-[15px] leading-snug">{SNIPPET}</pre>
      <p className="mt-2 text-[15px] leading-relaxed">
        Video, audio and face data never leave the device; the page sends computed features, passive signals and the form fields the customer typed, and the server scores them.
      </p>
    </details>
  );
}
