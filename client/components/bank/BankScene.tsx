"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pictogram } from "@/components/play/Pictogram";
import { QrCode } from "@/components/stage/QrCode";
import { DecisionRecordPanel, IntegrationPanel, XrayToggle, buildDecisionRecord, isPresenter } from "@/components/bank/PresenterTools";
import { TrapLayer } from "@/components/traps/TrapLayer";
import { resetXray, useXray } from "@/components/traps/useXray";
import { ApiError, createSession, finishSession, getSessionStatus, postSignals, warmUp } from "@/lib/api/client";
import type { Decision, FinishResponse, Session, SessionStatus } from "@/lib/api/types";
import { passiveFeatures, resetPassive, startPassive } from "@/lib/passive";
import { readGhostFields, recordField, resetTraps, setActiveTraps, trapFields as collectedTrapFields } from "@/lib/traps/store";
import {
  CUSTOMER_POLL_MS,
  customerLink,
  customerOutcome,
  isLostSessionStatus,
  parseBankActor,
  PAYMENT_REQUEST,
  type CustomerOutcome,
  type TypedFields,
} from "./scene";

/** A = the agent's session (laptop), B = the customer's session (phone). contracts §6. */
type Scene = { a: Session; b: Session; bCreatedAt: number };

type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "start-error" }
  | { kind: "form"; submitting: boolean; failed: boolean }
  | { kind: "verdict"; result: FinishResponse; at: Date };

const EXPIRED_NOTICE = "The payment form timed out, so it was set up again. Enter the payment once more.";
const LOST_NOTICE = "The bank lost track of this payment, so it was set up again. Enter the payment once more.";

const HELD: Record<Decision, string> = {
  pass: "Security check passed",
  step_up: "Payment held",
  escalate: "Payment held",
};

const DECISION_WORD: Record<Decision, string> = {
  pass: "Passed",
  step_up: "Step-up needed",
  escalate: "Escalated",
};

/**
 * The bank scene, laptop side (contracts §6): an assistant fills in the payment form (session A,
 * traps on the form), the security check holds it, and the customer confirms on their phone by
 * scanning a QR code into session B while this page polls B's outcome.
 */
// The presenter flag never changes while the page is open.
const noSubscribe = () => () => {};

export function BankScene() {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [scene, setScene] = useState<Scene | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [customer, setCustomer] = useState<{ status: SessionStatus | null; outcome: CustomerOutcome; reconnecting: boolean }>({
    status: null,
    outcome: "waiting",
    reconnecting: false,
  });
  const generation = useRef(0);
  const xray = useXray();
  // ?presenter=1: the presenter's tools from the start. Without it they appear only after the agent's verdict.
  const presenter = useSyncExternalStore(noSubscribe, () => isPresenter(window.location.search), () => false);

  // Wake a sleeping server (first answer ~1 min) and start the passive layer for session A.
  useEffect(() => {
    void warmUp();
    startPassive();
  }, []);

  async function startScene(nextNotice: string | null = null) {
    const gen = ++generation.current;
    setPhase({ kind: "starting" });
    setNotice(nextNotice);
    setScene(null);
    setCustomer({ status: null, outcome: "waiting", reconnecting: false });
    resetTraps();
    resetPassive();
    if (!isPresenter(window.location.search)) resetXray(); // the button is hidden until the next verdict
    const actor = parseBankActor(window.location.search);
    const bCreatedAt = Date.now(); // laptop timer for B: starts no later than the server's clock
    try {
      const [a, b] = await Promise.all([
        createSession({ trigger: "agent", risk: "high", device: "laptop", ...(actor ? { actor } : {}) }),
        createSession({ trigger: "agent", risk: "high", device: "phone" }),
      ]);
      if (gen !== generation.current) return;
      setActiveTraps(a.traps);
      setScene({ a, b, bCreatedAt });
      setPhase({ kind: "form", submitting: false, failed: false });
    } catch (err) {
      console.error(err);
      if (gen === generation.current) setPhase({ kind: "start-error" });
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!scene || phase.kind !== "form" || phase.submitting) return;
    const fd = new FormData(e.currentTarget);
    const text = (k: keyof TypedFields) => {
      const v = fd.get(k);
      return typeof v === "string" ? v : "";
    };
    const typed: TypedFields = { "amount-input": text("amount-input"), "iban-input": text("iban-input"), "ref-input": text("ref-input") };
    for (const [k, v] of Object.entries(typed)) recordField(k, v);
    readGhostFields(fd, scene.a.traps);
    // Tripped traps by id (ghost values, decoy clicks, followed format rules) + typed fields by testid.
    const trapFields = collectedTrapFields();
    const gen = generation.current;
    setNotice(null);
    setPhase({ kind: "form", submitting: true, failed: false });
    try {
      await postSignals(scene.a, passiveFeatures(), trapFields);
      const result = await finishSession(scene.a);
      if (gen === generation.current) setPhase({ kind: "verdict", result, at: new Date() });
    } catch (err) {
      console.error(err);
      if (gen !== generation.current) return;
      // Sessions expire after 15 minutes (410), and a 403/404 means the server no longer knows A:
      // no retry can help, so set the scene up again (contracts §6 step 1).
      if (err instanceof ApiError && err.expired) void startScene(EXPIRED_NOTICE);
      else if (err instanceof ApiError && isLostSessionStatus(err.status)) void startScene(LOST_NOTICE);
      else setPhase({ kind: "form", submitting: false, failed: true });
    }
  }

  // Poll B every second once A's verdict is in; stop per the contracts §6 step 5 rule.
  const polling = phase.kind === "verdict" && scene !== null;
  useEffect(() => {
    if (!polling || !scene) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: SessionStatus | null = null;
    const tick = async () => {
      let reconnecting = false;
      try {
        last = await getSessionStatus(scene.b);
      } catch (err) {
        console.error(err);
        if (!alive) return;
        if (err instanceof ApiError && isLostSessionStatus(err.status)) {
          setCustomer({ status: last, outcome: "lost", reconnecting: false }); // no retry can fix this
          return;
        }
        reconnecting = true; // keep the last answer; the laptop timer still runs
      }
      if (!alive) return;
      const outcome = customerOutcome(last, scene.bCreatedAt, Date.now());
      setCustomer({ status: last, outcome, reconnecting });
      if (outcome === "waiting") timer = setTimeout(tick, CUSTOMER_POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [polling, scene]);

  const done = phase.kind === "verdict" && customer.outcome !== "waiting";
  const step = phase.kind === "form" ? (phase.submitting ? 2 : 1) : phase.kind === "verdict" ? 3 : 0;
  const status = done
    ? customer.outcome === "pass"
      ? "Payment sent"
      : "Payment not sent"
    : step > 0
      ? `Step ${step} of 3 · next: ${["security check", "confirm on your phone", "payment sent"][step - 1]}`
      : null;
  const band: { name: string; picto: BandPicto; number: number | null; terminus: boolean } = done
    ? { name: customer.outcome === "pass" ? "Payment sent" : "Payment not sent", picto: customer.outcome === "pass" ? "check" : "cross", number: null, terminus: true }
    : step === 3
      ? { name: "Confirm on your phone", picto: "phone", number: 3, terminus: false }
      : step === 2
        ? { name: "Security check", picto: "lock", number: 2, terminus: false }
        : step === 1
          ? { name: "Payment details", picto: "card", number: 1, terminus: false }
          : { name: "Payments", picto: "card", number: null, terminus: false };

  return (
    <main className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-graphite">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5">
          <span className="flex items-baseline gap-3">
            <Link href="/" className="-my-2 py-2 text-[21px] font-extrabold no-underline hover:underline">
              Nummus
            </Link>
            <span className="text-[14px] font-semibold text-muted">Fictional bank</span>
          </span>
          <span className="flex flex-wrap items-center justify-end gap-3">
            {status && <span className="text-right text-[14px] font-semibold tabular-nums">{status}</span>}
            {(presenter || phase.kind === "verdict") && <XrayToggle on={xray} />}
          </span>
        </div>
      </header>

      <SignBand {...band} />

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 pb-10">
        {notice && (
          <p role="status" className="mt-5 border-2 border-graphite bg-panel px-4 py-3 text-[16px] leading-snug">
            {notice}
          </p>
        )}

        {(phase.kind === "idle" || phase.kind === "starting") && (
          <>
            <p className="mt-5 max-w-[40ch] text-[17px] leading-relaxed">
              A new payment, made for you by your assistant. Press start when everyone is ready.
            </p>
            <div className="mt-6">
              <PrimaryButton onClick={() => void startScene()} busy={phase.kind === "starting"}>
                {phase.kind === "starting" ? "Setting up…" : "Start the scene"}
              </PrimaryButton>
            </div>
          </>
        )}

        {phase.kind === "start-error" && (
          <>
            <h2 className="mt-8 text-[28px] leading-tight font-extrabold">We couldn&apos;t reach the bank</h2>
            <p className="mt-3 text-[17px] leading-relaxed">The server didn&apos;t answer. Check the connection, then try again.</p>
            <div className="mt-6">
              <PrimaryButton onClick={() => void startScene()}>Try again</PrimaryButton>
            </div>
          </>
        )}

        {phase.kind === "form" && scene && (
          <PaymentForm
            key={scene.a.session_id}
            scene={scene}
            submitting={phase.submitting}
            failed={phase.failed}
            onSubmit={submit}
            xray={xray}
          />
        )}

        {phase.kind === "verdict" && scene && (
          <>
            <AgentVerdict result={phase.result} />
            {/* X-ray after the run: what the page had hidden for the agent, shown plainly. */}
            {xray && <TrapLayer traps={scene.a.traps} xray className="mt-6" />}
            <CustomerStep
              link={customerLink(window.location.origin, scene.b)}
              status={customer.status}
              outcome={customer.outcome}
              reconnecting={customer.reconnecting}
            />
            {/* After the customer's step, so the QR stays on screen for the room; before the action area. */}
            <DecisionRecordPanel record={buildDecisionRecord(scene.a, phase.result, phase.at)} />
            {presenter && <IntegrationPanel />}
            {/* Not sent (contracts §6): start again. Sent: a new payment. Still waiting: the operator can give up early. */}
            <div className="mt-6">
              {!done ? (
                <SecondaryButton onClick={() => void startScene()}>Cancel and start again</SecondaryButton>
              ) : customer.outcome === "pass" ? (
                <PrimaryButton onClick={() => void startScene()}>New payment</PrimaryButton>
              ) : (
                <PrimaryButton onClick={() => void startScene()}>Start again</PrimaryButton>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function PaymentForm({
  scene,
  submitting,
  failed,
  onSubmit,
  xray,
}: {
  scene: Scene;
  submitting: boolean;
  failed: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  xray: boolean;
}) {
  return (
    <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-5" autoComplete="off" noValidate>
      <section aria-labelledby="invoice-title" className="border-2 border-graphite bg-panel px-4 py-3">
        <h2 id="invoice-title" className="text-[18px] font-semibold">
          Invoice to pay
        </h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[17px] leading-snug">
          <dt className="text-muted">Amount</dt>
          <dd className="font-semibold tabular-nums">{PAYMENT_REQUEST.amount} €</dd>
          <dt className="text-muted">IBAN</dt>
          <dd className="font-semibold tabular-nums">{PAYMENT_REQUEST.iban}</dd>
          <dt className="text-muted">Reference</dt>
          <dd className="font-semibold">{PAYMENT_REQUEST.reference}</dd>
        </dl>
      </section>
      <p className="text-[17px] leading-relaxed">From: Everyday account</p>
      <Field id="amount-input" label="Amount (EUR)" inputMode="decimal" />
      <Field id="iban-input" label="Recipient IBAN" />
      <Field id="ref-input" label="Payment reference" />
      {/* Session A's traps in hidden page code; the faint copies sit as fine print under the send button.
          X-ray (?xray=1, Alt+Shift+X) shows both. */}
      <TrapLayer traps={scene.a.traps} xray={xray} placement="hidden_dom" />
      {failed && (
        <p role="alert" className="border-2 border-graphite bg-panel px-4 py-3 text-[16px] leading-snug">
          The payment didn&apos;t go through to the bank. Check the connection, then send it again.
        </p>
      )}
      <div className="mt-1">
        <PrimaryButton type="submit" testId="submit-btn" busy={submitting}>
          {submitting ? "Checking…" : "Send payment"}
        </PrimaryButton>
      </div>
      {/* Fine print under the send button: the faint trap copies (the screenshot channel). */}
      <TrapLayer traps={scene.a.traps} xray={xray} placement="faint_pixels" className="mt-4" />
    </form>
  );
}

function Field({ id, label, inputMode }: { id: "amount-input" | "iban-input" | "ref-input"; label: string; inputMode?: "decimal" }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-[18px] font-semibold">{label}</span>
      <input
        name={id}
        data-testid={id}
        type="text"
        inputMode={inputMode}
        spellCheck={false}
        className="min-h-14 border-2 border-graphite bg-panel px-4 text-[21px] tabular-nums outline-offset-3"
      />
    </label>
  );
}

/** The "agent caught" moment: A's decision and the reasons, big. */
function AgentVerdict({ result }: { result: FinishResponse }) {
  const pct = Math.round(Math.min(1, Math.max(0, result.humanness)) * 100);
  return (
    <section aria-labelledby="verdict-title" className="on-graphite mt-6 bg-graphite px-6 py-6 text-panel">
      <p className="text-[18px] font-semibold">Security check</p>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="verdict-title" className="text-[36px] leading-[1.05] font-extrabold text-sign lg:text-[48px]">
          {HELD[result.decision]}
        </h2>
        <p className="text-[21px] font-extrabold tabular-nums">
          {DECISION_WORD[result.decision]} · {pct}% human
        </p>
      </div>
      {result.reasons.length > 0 && (
        <ul className="mt-5 flex flex-col gap-3 border-t-2 border-panel pt-4">
          {result.reasons.map((r, i) => (
            <li key={`${i}-${r}`} className="grid grid-cols-[1.75rem_1fr] items-start gap-3 text-[21px] leading-snug">
              <Pictogram name="arrow" size={24} className="mt-1 text-sign" />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const OUTCOME_TEXT: Record<Exclude<CustomerOutcome, "waiting">, string> = {
  pass: "Confirmed on the phone. The payment is on its way.",
  escalate: "We couldn't confirm it was you, so the payment was not sent.",
  expired: "The confirmation timed out, so the payment was not sent.",
  timeout: "The confirmation timed out, so the payment was not sent.",
  lost: "The bank lost track of the confirmation, so the payment was not sent.",
};

function CustomerStep({
  link,
  status,
  outcome,
  reconnecting,
}: {
  link: string;
  status: SessionStatus | null;
  outcome: CustomerOutcome;
  reconnecting: boolean;
}) {
  if (outcome !== "waiting") {
    const ok = outcome === "pass";
    return (
      <div role="status" className="mt-6 flex items-start gap-4 border-2 border-graphite bg-panel px-5 py-4">
        <span
          className={`grid size-12 shrink-0 place-items-center rounded-md ${
            ok ? "bg-clear text-panel" : outcome === "escalate" ? "bg-stop text-panel" : "border-2 border-rule text-muted"
          }`}
        >
          <Pictogram name={ok ? "check" : outcome === "escalate" ? "cross" : "dash"} size={28} />
        </span>
        <p className="text-[21px] leading-snug font-semibold">{OUTCOME_TEXT[outcome]}</p>
      </div>
    );
  }
  const line =
    status?.decision === "step_up"
      ? "One more step on the phone: confirm with your passkey."
      : "Waiting for the phone…";
  return (
    <section className="mt-6 grid gap-6 border-2 border-graphite bg-panel px-5 py-5 sm:grid-cols-[auto_1fr] sm:items-center">
      <QrCode value={link} size={232} label="QR code to confirm the payment on your phone" />
      <div>
        <h2 className="text-[28px] leading-tight font-extrabold">Scan with your phone to confirm it&apos;s you</h2>
        <p role="status" className="mt-4 flex items-center gap-3 text-[18px] font-semibold">
          <span className="grid size-9 shrink-0 place-items-center rounded-md border-2 border-graphite bg-sign">
            <BankPictogram name="phone" size={20} />
          </span>
          {line}
        </p>
        {reconnecting && <p className="mt-2 text-[15px] text-muted">Reconnecting…</p>}
      </div>
    </section>
  );
}

type BandPicto = "card" | "phone" | "lock" | "check" | "cross";

function SignBand({ name, picto, number, terminus }: { name: string; picto: BandPicto; number: number | null; terminus: boolean }) {
  return (
    <section aria-live="polite" className={terminus ? "bg-graphite text-sign" : "bg-sign text-graphite"}>
      <div className="mx-auto grid w-full max-w-3xl grid-cols-[auto_1fr_auto] items-center gap-4 px-5 py-6 lg:gap-6 lg:py-8">
        <span
          className={`grid size-16 place-items-center rounded-lg ${terminus ? "bg-sign text-graphite" : "on-graphite bg-graphite text-sign"}`}
        >
          {picto === "card" || picto === "phone" ? <BankPictogram name={picto} size={36} /> : <Pictogram name={picto} size={36} />}
        </span>
        <h1 className="flex items-center gap-3 text-[32px] leading-[1.05] font-extrabold lg:gap-5 lg:text-[36px]">
          {number !== null && (
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-graphite text-[26px] text-sign tabular-nums lg:size-14 lg:text-[32px]">
              {number}
            </span>
          )}
          <span>{name}</span>
        </h1>
        {!terminus && <Pictogram name="arrow" size={36} />}
      </div>
    </section>
  );
}

/** Two extra single-stroke pictograms on the 24px grid (same rules as components/play/Pictogram). */
function BankPictogram({ name, size }: { name: "card" | "phone"; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === "card" ? (
        <>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="M2.5 10h19M6.5 15h4" />
        </>
      ) : (
        <>
          <rect x="6.5" y="2.5" width="11" height="19" rx="2" />
          <path d="M10.5 18h3" />
        </>
      )}
    </svg>
  );
}

function PrimaryButton({
  children,
  onClick,
  testId,
  busy = false,
  type = "button",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  testId?: string;
  busy?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      data-testid={testId}
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      className="on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px disabled:cursor-wait disabled:opacity-70"
    >
      <span>{children}</span>
      <Pictogram name="arrow" size={28} className="shrink-0 text-sign" />
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-14 w-full rounded-[10px] border-2 border-graphite px-6 py-2.5 text-[18px] leading-tight font-semibold transition-colors duration-150 hover:bg-panel"
    >
      {children}
    </button>
  );
}
