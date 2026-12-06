"use client";

import { useEffect, useRef, useState } from "react";
import { TEST_COMPONENTS } from "@/components/tests/registry";
import { completeFeatures, FEATURE_KEYS, type TestProps, type TestResult } from "@/components/tests/types";
import { ResultScreen } from "@/components/result/ResultScreen";
import { resetTraps, setActiveTraps } from "@/lib/traps/store";
import { TrapLayer } from "@/components/traps/TrapLayer";
import { useXray } from "@/components/traps/useXray";
import { resetPassive, setCameraLabel, startPassive } from "@/lib/passive";
import { passkeysSupported, savedCredential } from "@/lib/passkey";
import { ApiError, createSession, getSessionStatus, isMock, joinSession, postResults, warmUp, type JoinResult } from "@/lib/api/client";
import { setMockOnly } from "@/lib/api/mock";
import { isTestId } from "@/lib/api/plans";
import type { Actor, CreateSessionBody, Device, PlanItem, Session, TestId } from "@/lib/api/types";
import { hasAsked, nextOpen, outcomeOf, type FlowState, type Need, type Outcome } from "@/lib/flow";
import { cameraUnavailableReason, detectDevice, openedCameraLabel, requestCamera, requestMotion, type Access } from "@/lib/permissions";
import { Pictogram, type PictogramName } from "./Pictogram";
import { HeadRule } from "@/components/site/SiteHead";

/** The server expires sessions after 15 min (server/config.py); renew one older than this on Start. */
const SESSION_MAX_AGE_MS = 10 * 60 * 1000;

const ACTORS: readonly Actor[] = ["human", "browser_use", "smart_bot", "replay"];

type JoinRef = { session_id: string; nonce: string };

/**
 * `/play?actor=` (contracts §7, default human), the dev-only `?only=<test_id>` (mock server only), and
 * `?session=&nonce=` from the bank QR code (contracts §6 step 4): run that existing session, not a new one.
 */
function readUrl(): { actor: Actor; only: TestId | null; join: JoinRef | null } {
  const q = new URLSearchParams(window.location.search);
  const a = q.get("actor");
  const only = q.get("only");
  const session_id = q.get("session")?.trim();
  const nonce = q.get("nonce")?.trim();
  return {
    actor: ACTORS.includes(a as Actor) ? (a as Actor) : "human",
    only: isTestId(only) ? only : null,
    join: session_id && nonce ? { session_id, nonce } : null,
  };
}

const sessionBody = (device: Device): CreateSessionBody => {
  const credential_id = savedCredential();
  return { trigger: "login", risk: "low", device, actor: readUrl().actor, ...(credential_id ? { credential_id } : {}) };
};

type Gate = {
  name: string;
  picto: PictogramName;
  seconds?: number;
  what: string;
  needs?: Need[];
};

const TESTS: Record<TestId, Gate & { seconds: number }> = {
  pursuit: {
    name: "Follow the shape",
    picto: "pursuit",
    seconds: 10,
    what: "A shape hides in moving noise. Keep your finger or pointer on it as it drifts.",
  },
  light_move: {
    name: "Light & move",
    picto: "light",
    seconds: 12,
    what: "Bring the phone closer to your face and away again while the screen slowly changes colour.",
    needs: ["camera", "motion"],
  },
  hand_over_face: {
    name: "Hand over face",
    picto: "hand",
    seconds: 6,
    what: "Follow two quick gestures in front of the camera.",
    needs: ["camera"],
  },
  mirror_hand: {
    name: "Mirror hand",
    picto: "mirror",
    seconds: 20,
    what: "Trace a path while the cursor is turned at an angle.",
  },
};

function accessGate(device: Device): Gate {
  return device === "phone"
    ? { name: "Camera & motion", picto: "camera", what: "Your browser will ask for the camera and the motion sensors." }
    : { name: "Camera", picto: "camera", what: "Your browser will ask for the camera." };
}

export function PlayFlow() {
  const [device, setDevice] = useState<Device | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionAt, setSessionAt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [step, setStep] = useState(0); // 0 = access gate, 1..n = tests, n+1 = done
  const [camera, setCamera] = useState<Access>("idle");
  const [motion, setMotion] = useState<Access>("idle");
  // Start (start-btn) and the permission tap (sensors-allow-btn) are two taps (contracts §4).
  const [ready, setReady] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({});
  const [run, setRun] = useState(0);
  const [posting, setPosting] = useState(false);
  const [expired, setExpired] = useState(false);
  // Bank phone side: this page runs the laptop's session B, so there is no new session to start.
  // "step_up": B already finished with a step-up; the passkey sign-in is offered again (reload, second scan).
  const [joinState, setJoinState] = useState<"none" | "open" | "finished" | "step_up" | "bad_link">("none");
  const joining = joinState !== "none";
  // Each test reports once; a late or second callback (socket onclose after unmount, a timer after
  // skip) for a step already handled is ignored, however many steps later it arrives. A ref, so two
  // calls in one tick can't both pass. Keys hold the session id, so a new session starts clean.
  const handledSteps = useRef(new Set<string>());
  const slotRef = useRef<HTMLDivElement>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const xray = useXray();

  // The passive layer listens for the whole page life (PROJECT_PLAN §5).
  useEffect(() => {
    startPassive();
  }, []);

  // Each session has its own traps and canaries: start their record clean.
  useEffect(() => {
    resetTraps();
    resetPassive();
    if (session) setActiveTraps(session.traps);
  }, [session]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Created on load because the gate list shows the server's plan before the tap.
  // `cancelled` drops a stale answer (StrictMode's double run in dev, or a restart mid-request).
  useEffect(() => {
    let cancelled = false;
    const d = detectDevice();
    const { only, join } = readUrl();
    try {
      if (only && isMock()) setMockOnly(only);
    } catch {
      // production build without a server URL: createSession below shows the error screen
    }
    // Wake a sleeping server first: its first answer can take ~1 min, past the request timeout.
    warmUp()
      .then(async (): Promise<JoinResult | { kind: "step_up" }> => {
        if (!join) return { kind: "open", session: await createSession(sessionBody(d)) };
        const r = await joinSession(join);
        // A finished B can still take the passkey sign-in and a new /finish while it hasn't expired
        // (contracts §1), so a step-up offers it again. Pass and escalate are final.
        if (r.kind !== "finished" || !passkeysSupported()) return r;
        return (await getSessionStatus(join)).decision === "step_up" ? { kind: "step_up" } : r;
      })
      .then((r) => {
        if (cancelled) return;
        setJoinState(!join ? "none" : r.kind === "finished" || r.kind === "step_up" ? r.kind : "open");
        if (r.kind === "expired") return setExpired(true);
        if (r.kind === "finished") return;
        if (r.kind === "step_up") return setSession({ ...join!, plan: [], traps: [] });
        // Session B is always a phone session (contracts §6 step 1): its plan needs the motion prompt
        // even where the device check guesses "laptop" (an iPad reporting as a Mac, desktop mode).
        setDevice(join ? "phone" : d);
        setSession(r.session);
        setSessionAt(Date.now());
      })
      .catch((err) => {
        console.error(err);
        if (cancelled) return;
        // A wrong nonce or an unknown session: the same link can never work, so no "Try again".
        if (join && err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setJoinState("bad_link");
        } else setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [run]);

  // When the buttons swap (Start → access result → tests), the focused button unmounts and focus would
  // fall back to <body>. Hand it to the new first button, but never steal focus the user put elsewhere.
  const actionsRef = useRef<HTMLDivElement>(null);
  const viewKey = `${session?.session_id}:${step}:${ready}:${hasAsked({ camera })}`;
  const lastViewKey = useRef(viewKey);
  useEffect(() => {
    if (lastViewKey.current === viewKey) return;
    const firstLoad = run === 0 && lastViewKey.current.startsWith("undefined:");
    lastViewKey.current = viewKey;
    if (firstLoad) return; // the page just opened: leave focus where the browser put it
    const active = document.activeElement;
    if (active && active !== document.body) return;
    // A test gate has its controls inside the (lazy-loaded) test: focus its container instead.
    const button = actionsRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])");
    (button ?? slotRef.current)?.focus();
  }, [viewKey, run]);

  // On phones the action bar sticks to the bottom of the screen, on top of the content behind it, and a
  // blocked camera makes it taller (two buttons). So once per camera and motion answer, scroll the result
  // into view with the bar's height (measured now, buttons already swapped) as its scroll margin: it stops
  // above the bar, not under it. Not the page's scroll padding: that would make every focus move onto a
  // bar button scroll the page to the bottom. Desktop (bar not sticky, lg: and up) is left alone.
  const accessRef = useRef<HTMLDivElement>(null);
  const answer = step === 0 && hasAsked({ camera }) ? `${camera}:${motion}` : null;
  useEffect(() => {
    const bar = actionsRef.current;
    const result = accessRef.current;
    if (!answer || !bar || !result || getComputedStyle(bar).position !== "sticky") return;
    result.style.scrollMarginBottom = `${bar.offsetHeight}px`;
    result.scrollIntoView?.({ block: "nearest" });
  }, [answer]);

  // Back to a clean first gate: no session (the loading screen shows), nothing asked, nothing decided.
  function resetFlow() {
    setSession(null);
    setStep(0);
    setCamera("idle");
    setMotion("idle");
    setReady(false);
    setOutcomes({});
    setCameraLabel(undefined); // a new session reports only a camera it opens itself
  }

  function retry() {
    resetFlow();
    setLoadError(false);
    setExpired(false);
    setRun((r) => r + 1);
  }

  if (joinState === "bad_link") {
    return (
      <Shell head={<HeadRule home />}>
        <div className="mx-auto w-full max-w-xl px-5 pt-8">
          <h1 className="text-[28px] font-extrabold leading-tight">This code doesn&apos;t work</h1>
          <p className="mt-3 text-[17px] leading-relaxed">
            Start the payment again on the laptop, then scan the new code.
          </p>
        </div>
      </Shell>
    );
  }

  if (joining && (expired || joinState === "finished")) {
    return (
      <Shell head={<HeadRule home />}>
        <div className="mx-auto w-full max-w-xl px-5 pt-8">
          <h1 className="text-[28px] font-extrabold leading-tight">
            {expired ? "This payment check timed out" : "This payment check is already done"}
          </h1>
          <p className="mt-3 text-[17px] leading-relaxed">
            {expired
              ? "A check stays open for 15 minutes. Start the payment again on the laptop, then scan the new code."
              : "The laptop shows the outcome. To check again, start the payment again on the laptop and scan the new code."}
          </p>
        </div>
      </Shell>
    );
  }

  if (expired) {
    return (
      <Shell head={<HeadRule home />}>
        <div className="mx-auto w-full max-w-xl px-5 pt-8">
          <h1 className="text-[28px] font-extrabold leading-tight">This check timed out</h1>
          <p className="mt-3 text-[17px] leading-relaxed">A check stays open for 15 minutes. Start a fresh one; it only takes a minute.</p>
          <div className="mt-6">
            <PrimaryButton onClick={retry}>Start again</PrimaryButton>
          </div>
        </div>
      </Shell>
    );
  }

  if (loadError) {
    return (
      <Shell head={<HeadRule home />}>
        <div className="mx-auto w-full max-w-xl px-5 pt-8">
          <h1 className="text-[28px] font-extrabold leading-tight">We couldn&apos;t start the check</h1>
          <p className="mt-3 text-[17px] leading-relaxed">The server didn&apos;t answer. Check your connection, then try again.</p>
          <div className="mt-6">
            <PrimaryButton onClick={retry}>Try again</PrimaryButton>
          </div>
        </div>
      </Shell>
    );
  }

  if (joinState === "step_up" && session) {
    return (
      <Shell head={<HeadRule />}>
        <GateBand stepKey={0} gate={null} number={null} advance={false} />
        <div className="mx-auto w-full max-w-xl px-5 lg:max-w-3xl">
          <ResultScreen key={session.session_id} session={session} confirmFirst resumed onExpired={() => setExpired(true)} />
        </div>
      </Shell>
    );
  }

  if (!session || !device) {
    return (
      <Shell head={<HeadRule home />}>
        <p className="mx-auto w-full max-w-xl px-5 pt-8 text-[17px]" role="status">
          Preparing your tests…
        </p>
      </Shell>
    );
  }

  const gates: Gate[] = [accessGate(device), ...session.plan.map((p) => TESTS[p.test])];
  const total = gates.length;
  const flow: FlowState = { needs: gates.map((g) => g.needs), step, camera, motion, outcomes };
  const asked = hasAsked(flow);

  const done = step >= total;
  const current = done ? null : gates[step];
  const nextIndex = nextOpen(flow, step);
  const next = nextIndex < total ? gates[nextIndex] : null;
  const testSeconds = Math.max(10, Math.round(session.plan.reduce((s, p) => s + TESTS[p.test].seconds, 0) / 10) * 10);

  const askAccess = async () => {
    // Motion first and synchronously: iOS only allows it directly inside the tap. Elsewhere the motion
    // probe waits until the camera prompt is answered, so a slow answer can't make it time out.
    let cameraSettled = () => {};
    const cameraDone = new Promise<void>((resolve) => (cameraSettled = resolve));
    const motionResult = device === "phone" ? requestMotion(cameraDone) : Promise.resolve<Access>("unavailable");
    const cameraResult = requestCamera().finally(cameraSettled);
    setCamera("asking");
    setMotion("asking");
    // A page left open past the server's session lifetime gets a fresh session before the tests start.
    // Never for the bank's session B: the laptop waits on that one session.
    const renewed = !joining && Date.now() - sessionAt > SESSION_MAX_AGE_MS ? createSession(sessionBody(device)) : null;
    const [c, m] = await Promise.all([cameraResult, motionResult]);
    if (renewed) {
      try {
        setSession(await renewed);
        setSessionAt(Date.now());
      } catch (err) {
        console.error(err);
        resetFlow();
        setLoadError(true);
        return;
      }
    }
    setCamera(c);
    setMotion(m);
    if (c === "granted") setCameraLabel(openedCameraLabel());
  };

  function advance(outcome: Outcome) {
    setOutcomes((o) => ({ ...o, [step]: outcome }));
    setStep(nextIndex);
  }

  const item: PlanItem | null = step > 0 && step <= session.plan.length ? session.plan[step - 1] : null;

  const stepKey = `${session.session_id}:${step}`;
  function claim(): boolean {
    if (handledSteps.current.has(stepKey)) return false;
    handledSteps.current.add(stepKey);
    return true;
  }

  function skip() {
    if (claim()) advance("skipped");
  }

  // A test hands back its features: post them, then move on. Incomplete features or a failed post
  // (network) count as skipped: the server routes the test to the fallback floor, never a block
  // (contracts §1–§2). An expired session (410) gets the "timed out" screen and a fresh start.
  async function complete(test: TestId, r: TestResult) {
    if (!session || !claim()) return;
    if (!completeFeatures(r.features, FEATURE_KEYS[test])) {
      console.warn(`${test}: incomplete features, counted as skipped`, r.features);
      advance("skipped");
      return;
    }
    setPosting(true);
    try {
      await postResults(session, test, r.features, r.client_duration_ms);
      advance("cleared");
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.expired) setExpired(true);
      else advance("skipped");
    } finally {
      setPosting(false);
    }
  }


  const status = done
    ? `All ${total} gates done`
    : `Gate ${step + 1} of ${total} · next: ${next?.name ?? "your result"}`;
  // From Start to the result a run is under way: the logo is plain text, so a stray tap can't end it.
  // The bank phone's run (intro to payment confirmation) keeps it plain too: the laptop waits on session B.
  // Its end screens (bad link, timed out, already done) do link: nothing waits on them.
  const home = !joining && (done || (step === 0 && !ready));

  return (
    <Shell head={<HeadRule home={home} status={status} />}>
      <GateBand stepKey={step} gate={current} number={done ? null : step + 1} advance={step > 0} />

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 lg:max-w-3xl">
        {step === 0 && !asked && (
          <p className="mt-5 max-w-[40ch] text-[17px] leading-relaxed">
            A {device === "phone" ? "camera and motion" : "camera"} check
            {session.plan.length > 0
              ? `, then ${session.plan.length} short ${session.plan.length === 1 ? "test" : "tests"}, about ${testSeconds} seconds`
              : ""}
            . We look for the small imperfections only people make.
          </p>
        )}

        {step === 0 && !asked && (
          <>
            <PrivacyPanel device={device} />
            <p className="mt-4 text-[15px] text-muted">{gates[0].what}</p>
          </>
        )}

        {/* Mounted before the answer arrives, so screen readers announce the camera and motion result. */}
        {step === 0 && (
          <div ref={accessRef} role="status">
            {asked && <AccessResult device={device} camera={camera} motion={motion} />}
          </div>
        )}

        {step > 0 && current && item && (
          <>
            <p className="mt-5 max-w-[40ch] text-[17px] leading-relaxed">{current.what}</p>
            <div ref={slotRef} tabIndex={-1} className="outline-none">
              {posting ? (
                <p className="mt-4 text-[17px]" role="status">Saving…</p>
              ) : (
                <TestSlot
                  key={`${session.session_id}:${step}`}
                  item={item}
                  session={session}
                  device={device}
                  reducedMotion={reducedMotion}
                  onComplete={(r) => complete(item.test, r)}
                  onSkip={skip}
                />
              )}
            </div>
          </>
        )}

        {done && (
          <ResultScreen key={session.session_id} session={session} confirmFirst={joining} onExpired={() => setExpired(true)} />
        )}

        <GateList gates={gates} step={step} outcomeOf={(i) => outcomeOf(flow, i)} />
        {gates.some((_, i) => i > 0 && outcomeOf(flow, i) === "skipped") && <SkippedNote />}

        {/* Below the gate list, out of the reading flow (X-ray shows it plainly). Hidden-code copies only:
            the faint ones sit with the fine print at the bottom of the page. */}
        <div className="mt-3">
          {/* Keyed by session: a renewed session's ghost field starts empty, matching the reset store. */}
          <TrapLayer key={session.session_id} traps={session.traps} xray={xray} placement="hidden_dom" />
        </div>


        {/* The bank phone has nothing to offer here once done: no empty sticky bar. */}
        {!(done && joining) && (
          <div ref={actionsRef} className="sticky bottom-0 -mx-5 mt-auto border-t-2 border-graphite bg-floor px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] lg:static lg:mx-0 lg:mt-6 lg:border-0 lg:px-0 lg:pt-0">
            {step === 0 && !asked && !ready && (
              <>
                <PrimaryButton testId="start-btn" onClick={() => setReady(true)}>
                  Start the check
                </PrimaryButton>
                <p className="mt-3 text-center text-[15px]">You can skip any test you can&apos;t do.</p>
              </>
            )}

            {step === 0 && !asked && ready && (
              <>
                <PrimaryButton testId="sensors-allow-btn" onClick={askAccess} busy={camera === "asking"}>
                  {camera === "asking"
                    ? "Waiting for your browser…"
                    : device === "phone"
                      ? "Allow camera and motion"
                      : "Allow the camera"}
                </PrimaryButton>
                <p className="mt-3 text-center text-[15px]">You can skip any test you can&apos;t do.</p>
              </>
            )}

            {step === 0 && asked && camera === "granted" && (
              <PrimaryButton testId="test-next-btn" onClick={() => advance("cleared")}>
                Next: {next?.name ?? "your result"}
              </PrimaryButton>
            )}

            {step === 0 && asked && camera === "denied" && (
              <div className="flex flex-col gap-3">
                <PrimaryButton onClick={askAccess}>Try again</PrimaryButton>
                <SecondaryButton testId="test-next-btn" onClick={() => advance("skipped")}>
                  Continue without camera
                </SecondaryButton>
              </div>
          )}

          {step === 0 && asked && camera === "unavailable" && (
            <PrimaryButton testId="test-next-btn" onClick={() => advance("skipped")}>
              Skip the camera
            </PrimaryButton>
          )}

          {done && <PrimaryButton onClick={retry}>Run the check again</PrimaryButton>}
        </div>
        )}
      </div>

      {/* Fine print: the faint trap copies, at the bottom of the page and aligned to the column. */}
      <TrapLayer
        key={`${session.session_id}:fine-print`}
        traps={session.traps}
        xray={xray}
        placement="faint_pixels"
        className="mx-auto w-full max-w-xl px-5 pt-6 pb-4 lg:max-w-3xl"
      />
    </Shell>
  );
}

/** Renders the registry component for one plan item (the props are typed per test). */
function TestSlot({ item, ...rest }: { item: PlanItem } & Omit<TestProps, "params">) {
  const Test = TEST_COMPONENTS[item.test] as React.ComponentType<TestProps>;
  return (
    <div className="mt-4">
      <Test params={item.params as TestProps["params"]} {...rest} />
    </div>
  );
}

function Shell({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col">
      {head}
      {children}
    </main>
  );
}

function GateBand({
  stepKey,
  gate,
  number,
  advance,
}: {
  stepKey: number;
  gate: Gate | null;
  number: number | null;
  advance: boolean;
}) {
  const terminus = gate === null;
  return (
    // The live region stays mounted; only the inner sign re-keys, so screen readers announce each new gate.
    <section aria-live="polite" className={terminus ? "bg-graphite text-sign" : "bg-sign text-graphite"}>
      <div
        key={stepKey}
        className={`${advance ? "sign-advance " : ""}mx-auto grid w-full max-w-xl grid-cols-[auto_1fr_auto] items-center gap-4 px-5 py-6 lg:max-w-3xl lg:gap-6 lg:py-9`}
      >
        <span
          className={`grid size-16 place-items-center rounded-lg lg:size-20 ${
            terminus ? "bg-sign text-graphite" : "on-graphite bg-graphite text-sign"
          }`}
        >
          <Pictogram name={gate?.picto ?? "check"} size={36} className="lg:size-11" />
        </span>
        <h1 className="flex items-center gap-3 text-[32px] font-extrabold leading-[1.05] lg:gap-5 lg:text-[48px]">
          {number !== null && (
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-graphite text-[26px] text-sign tabular-nums lg:size-16 lg:text-[36px]">
              {number}
            </span>
          )}
          <span>{gate?.name ?? "Your result"}</span>
        </h1>
        {!terminus && <Pictogram name="arrow" size={36} className="lg:size-12" />}
      </div>
    </section>
  );
}

function GateList({
  gates,
  step,
  outcomeOf,
}: {
  gates: Gate[];
  step: number;
  outcomeOf: (i: number) => Outcome | undefined;
}) {
  return (
    <ol className="mt-6 border-t-2 border-graphite" aria-label="Gates">
      {gates.map((g, i) => {
        const outcome = outcomeOf(i);
        const isCurrent = i === step && !outcome;
        return (
          <li
            key={g.name}
            aria-current={isCurrent ? "step" : undefined}
            className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 border-b border-rule py-3 text-[18px] font-semibold"
          >
            <GateTile index={i} outcome={outcome} current={isCurrent} />
            <span>{g.name}</span>
            <span className="text-[15px] font-normal tabular-nums text-muted">
              {outcome === "cleared" && "Cleared"}
              {outcome === "skipped" && "Skipped"}
              {!outcome && (isCurrent ? "Now" : g.seconds ? `${g.seconds} s` : "")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function GateTile({ index, outcome, current }: { index: number; outcome?: Outcome; current: boolean }) {
  if (outcome === "cleared") {
    return (
      <span className="grid size-9 place-items-center rounded-md bg-clear text-panel">
        <Pictogram name="check" size={20} />
        <span className="sr-only">Cleared</span>
      </span>
    );
  }
  if (outcome === "skipped") {
    return (
      <span className="grid size-9 place-items-center rounded-md border-2 border-rule text-muted">
        <Pictogram name="dash" size={20} />
        <span className="sr-only">Skipped</span>
      </span>
    );
  }
  return (
    <span
      className={`grid size-9 place-items-center rounded-md font-extrabold tabular-nums ${
        current ? "border-2 border-graphite bg-sign text-graphite" : "bg-graphite text-panel"
      }`}
    >
      {index + 1}
    </span>
  );
}

const CAMERA_UNAVAILABLE: Record<ReturnType<typeof cameraUnavailableReason>, string> = {
  insecure: "Not available here. The camera only works on a secure (https) page.",
  no_api: "This browser can't open the camera. Open the page in Chrome or Safari.",
  no_camera: "No front camera found on this device.",
};

function AccessResult({ device, camera, motion }: { device: Device; camera: Access; motion: Access }) {
  return (
    <div className="mt-5 flex flex-col gap-3">
      <AccessRow
        label="Camera"
        state={camera}
        help={{
          denied: "Blocked. Allow the camera for this site in your browser settings, then try again.",
          unavailable: CAMERA_UNAVAILABLE[camera === "unavailable" ? cameraUnavailableReason() : "no_camera"],
        }}
      />
      {device === "phone" && (
        <AccessRow
          label="Motion sensors"
          state={motion}
          help={{
            denied: "Blocked. Light & move will be skipped.",
            unavailable: "Not available on this device. Light & move will be skipped.",
          }}
        />
      )}
    </div>
  );
}

function AccessRow({
  label,
  state,
  help,
}: {
  label: string;
  state: Access;
  help: { denied: string; unavailable: string };
}) {
  const ok = state === "granted";
  const blocked = state === "denied";
  return (
    <div className="flex items-start gap-3 border-2 border-graphite bg-panel px-4 py-3">
      <span
        className={`grid size-8 shrink-0 place-items-center rounded-md ${
          ok ? "bg-clear text-panel" : blocked ? "bg-stop text-panel" : "border-2 border-rule text-muted"
        }`}
      >
        <Pictogram name={ok ? "check" : blocked ? "cross" : "dash"} size={18} />
      </span>
      <p className="text-[16px] leading-snug">
        <strong className="font-extrabold">{label}: </strong>
        {ok ? "Allowed." : state === "asking" ? "Waiting…" : blocked ? help.denied : help.unavailable}
      </p>
    </div>
  );
}

/** Shown before the camera prompt. Every claim here must stay true (AGENTS.md §7): MediaPipe runs in
 *  the browser (WebAssembly), its telemetry is answered locally (lib/vision/mediapipe.ts), and only the
 *  computed features are posted. Not "anonymous": results are tied to the session (and a passkey). */
function PrivacyPanel({ device }: { device: Device }) {
  return (
    <section
      aria-labelledby="privacy-title"
      className="mt-5 flex items-start gap-3 border-2 border-graphite bg-panel px-4 py-3"
    >
      <Pictogram name="lock" size={22} className="mt-1 shrink-0" />
      <div>
        <h2 id="privacy-title" className="text-[17px] font-extrabold leading-snug">
          Processed on your {device}
        </h2>
        <p className="mt-1 text-[15px] leading-snug">
          Camera frames are analysed inside your browser and never leave this {device}. No video, photos or
          face data are uploaded or stored. Only scores and timings, worked out on this {device}, are sent.
        </p>
      </div>
    </section>
  );
}

/** Why a skipped test is fine. Shown only for a skipped planned test, not for the camera gate alone.
 *  True to server/scoring.py: a test not completed routes to the passkey step-up (fallback floor), never
 *  to "escalate" on its own; it is not re-weighted into an easy pass either. */
function SkippedNote() {
  return (
    <p
      className="mt-4 flex items-start gap-3 border-2 border-graphite bg-panel px-4 py-3 text-[15px] leading-snug"
    >
      <Pictogram name="dash" size={22} className="mt-px shrink-0" />
      <span>
        <strong className="font-extrabold">Skipped a test? That&apos;s fine.</strong> A missing camera, sensor or a
        test you can&apos;t do is never counted as a sign of a bot. Instead you&apos;ll usually confirm with your
        passkey, with a lower limit.
      </span>
    </p>
  );
}

function PrimaryButton({
  children,
  onClick,
  testId,
  busy = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  testId?: string;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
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

function SecondaryButton({
  children,
  onClick,
  testId,
}: {
  children: React.ReactNode;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="min-h-14 w-full rounded-[10px] border-2 border-graphite px-6 py-2.5 text-[18px] leading-tight font-semibold transition-colors duration-150 hover:bg-panel"
    >
      {children}
    </button>
  );
}
