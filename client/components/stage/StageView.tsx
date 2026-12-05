"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pictogram } from "@/components/play/Pictogram";
import type { Actor, Decision, LeaderboardEntry, StageSession } from "@/lib/api/types";
import { FAMILIES } from "@/lib/api/types";
import {
  ACTOR_LABELS,
  attackMatrix,
  cellState,
  formatPercent,
  humanFalsePositives,
  latestPerActor,
  LEADERBOARD_CAP,
  rowsThatFit,
  type CellState,
  type MatrixRow,
} from "./aggregate";
import { QrCode } from "./QrCode";
import { Radar } from "./Radar";
import { FAMILY_LABELS, formatScore } from "./radarGeometry";
import { useStageData } from "./useStageData";

const DECISION_LABELS: Record<Decision, string> = {
  pass: "Passed",
  step_up: "Step-up",
  escalate: "Escalated",
};

// The page origin, read on the client only (the server render has no `location`).
const noSubscribe = () => () => {};
const useOrigin = () =>
  useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );

/** Projector view: who is winning, humans or bots. Polls GET /stage and GET /leaderboard. */
export function StageView() {
  const { data, reconnecting } = useStageData();
  const origin = useOrigin();
  const sessions = data?.sessions ?? [];
  const playUrl = origin ? `${origin}/play` : "";
  const matrix = attackMatrix(sessions);

  const status = !data
    ? reconnecting
      ? "Can't reach the server · retrying"
      : "Loading…"
    : `Live · ${sessions.length} finished ${sessions.length === 1 ? "run" : "runs"}`;

  return (
    <main className="flex min-h-dvh flex-col 2xl:h-dvh">
      <header className="border-b-2 border-graphite">
        <div className="flex items-center justify-between gap-6 px-8 py-4">
          <span className="text-[26px] font-extrabold">Probatio</span>
          <span className="flex items-center gap-4 text-[21px] font-semibold tabular-nums" role="status">
            {data && reconnecting && <span className="text-muted">Reconnecting…</span>}
            <span>{status}</span>
          </span>
        </div>
      </header>

      <section className="bg-sign text-graphite">
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-6 px-8 py-4">
          <span className="on-graphite grid size-18 place-items-center rounded-lg bg-graphite text-sign">
            <RadarPictogram />
          </span>
          <h1 className="text-[48px] leading-[1.05] font-extrabold">Humans vs bots</h1>
          <span className="flex items-center gap-4 text-[28px] font-extrabold">
            Scan to play
            {/* Below xl the QR panel sits under the content, so the arrow points down. */}
            <Pictogram name="arrow" size={44} className="rotate-90 xl:rotate-0" />
          </span>
        </div>
      </section>

      <div className="grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[1fr_28rem]">
        <div className="flex min-w-0 flex-col 2xl:min-h-0 2xl:overflow-y-auto">
          <Region title="Latest runs">
            {data && sessions.length === 0 ? (
              <p className="text-[26px]">No finished runs yet. Scan the code to be the first.</p>
            ) : (
              <Radars sessions={sessions} />
            )}
          </Region>
          <Region title="Attack matrix" note="Mean score per family. Below −0.5 the layer caught the bot; above +0.5 the bot got through.">
            <AttackMatrix rows={matrix} loaded={!!data} />
          </Region>
        </div>

        <aside className="flex min-h-0 flex-col border-t-2 border-graphite xl:border-t-0 xl:border-l-2">
          <div className="on-graphite bg-graphite px-8 py-5 text-panel">
            <div className="flex items-center gap-6">
              <div className="shrink-0 border-4 border-panel">
                {playUrl ? <QrCode value={playUrl} size={188} label={`QR code: ${playUrl}`} /> : <div className="size-[188px] bg-panel" />}
              </div>
              <div className="min-w-0">
                <p className="text-[32px] leading-tight font-extrabold text-sign">Are you human?</p>
                <p className="mt-2 text-[21px] leading-snug">Scan with your phone camera and take the check.</p>
              </div>
            </div>
            <p className="mt-3 truncate text-[21px] font-semibold tabular-nums">{playUrl.replace(/^https?:\/\//, "")}</p>
          </div>
          <Region title="Leaderboard" grow>
            <Leaderboard entries={data?.leaderboard ?? []} loaded={!!data} />
          </Region>
          <Region title="Human false positives" top>
            <FalsePositives sessions={sessions} />
          </Region>
        </aside>
      </div>
    </main>
  );
}

/** A hairline-ruled stage region. `grow` fills the leftover height and clips what doesn't fit; `top` rules the top instead of the bottom. */
function Region({
  title,
  note,
  grow,
  top,
  children,
}: {
  title: string;
  note?: string;
  grow?: boolean;
  top?: boolean;
  children: React.ReactNode;
}) {
  const rule = grow ? "flex min-h-0 flex-1 flex-col overflow-hidden" : top ? "border-t-2 border-graphite" : "border-b-2 border-graphite";
  return (
    <section className={`px-8 py-5 ${rule}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-[28px] font-extrabold">{title}</h2>
        {note && <p className="text-[18px] text-muted">{note}</p>}
      </div>
      <div className={grow ? "mt-4 min-h-0 flex-1" : "mt-4"}>{children}</div>
    </section>
  );
}

function Radars({ sessions }: { sessions: StageSession[] }) {
  const latest = latestPerActor(sessions);
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(17rem,1fr))] gap-3">
      {latest.map((s) => (
        <li key={s.actor} className="on-graphite flex min-w-0 flex-col bg-graphite px-4 pt-3 pb-2 text-panel">
          <div className="flex items-baseline justify-between gap-3">
            <span className={`text-[26px] font-extrabold ${s.actor === "human" ? "text-sign" : ""}`}>
              {ACTOR_LABELS[s.actor as Actor]}
            </span>
            <span className="text-[36px] leading-none font-extrabold tabular-nums">{formatPercent(s.humanness)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-[18px]">
            <span className="truncate">{s.nickname}</span>
            <span className="shrink-0 font-semibold">{DECISION_LABELS[s.decision] ?? s.decision}</span>
          </div>
          <div className="mt-1 flex justify-center">
            {/* The % sits in the header at projector size, so the radar's own middle label stays off. */}
            <Radar
              families={s.families}
              size={160}
              labelSize={20}
              tone={s.actor === "human" ? "sign" : "panel"}
              label={`Latest ${ACTOR_LABELS[s.actor as Actor]}, ${s.nickname}, ${formatPercent(s.humanness)} human, ${DECISION_LABELS[s.decision] ?? s.decision}`}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const CELL_CLASS: Record<CellState, string> = {
  caught: "bg-stop text-panel",
  beaten: "bg-clear text-panel",
  none: "bg-panel text-graphite",
};

const CELL_WORD: Record<CellState, string> = {
  caught: "Caught",
  beaten: "Got through",
  none: "No signal",
};

function AttackMatrix({ rows, loaded }: { rows: MatrixRow[]; loaded: boolean }) {
  if (loaded && rows.every((r) => r.count === 0)) return <p className="text-[26px]">No bot runs yet.</p>;
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <thead>
        <tr className="border-b-2 border-graphite text-[18px] 2xl:text-[21px]">
          <th scope="col" className="w-[9rem] py-2 pr-3 font-semibold 2xl:w-[13rem]">Bot</th>
          {FAMILIES.map((f) => (
            <th key={f} scope="col" className="px-2 py-2 font-semibold break-words">{FAMILY_LABELS[f]}</th>
          ))}
          <th scope="col" className="w-[4.5rem] py-2 pl-3 text-right font-semibold 2xl:w-[6rem]">Runs</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.actor} className="border-b border-rule">
            <th scope="row" className="py-2 pr-3 text-[21px] font-extrabold 2xl:text-[26px]">{ACTOR_LABELS[r.actor]}</th>
            {FAMILIES.map((f) => {
              const mean = r.means[f];
              const state = cellState(mean);
              return (
                <td key={f} className="p-1">
                  {mean === null ? (
                    <span className="block px-3 py-2 text-[26px] text-muted">–</span>
                  ) : (
                    <span className={`flex flex-col px-3 py-1.5 ${CELL_CLASS[state]}`}>
                      <span className="text-[28px] leading-tight font-extrabold tabular-nums">{formatScore(mean)}</span>
                      <span className="text-[16px] leading-tight font-semibold">{CELL_WORD[state]}</span>
                    </span>
                  )}
                </td>
              );
            })}
            <td className="py-2 pl-3 text-right text-[28px] font-extrabold tabular-nums">{r.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FalsePositives({ sessions }: { sessions: StageSession[] }) {
  const fp = humanFalsePositives(sessions);
  if (fp.humans === 0) return <p className="text-[26px]">No human runs yet.</p>;
  return (
    <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
      <span className="text-[36px] leading-none font-extrabold tabular-nums">
        {fp.flagged} of {fp.humans}
      </span>
      <span className="text-[21px] leading-snug">
        {fp.humans === 1 ? "person" : "people"} didn&apos;t pass straight away
        <span className="font-extrabold tabular-nums"> ({formatPercent(fp.share)})</span>: a second check, never a block.
      </span>
    </p>
  );
}

const LEADER_ROW_PX = 56;

/**
 * From 2xl up the page is exactly one screen tall (`2xl:h-dvh`), so the leaderboard box has a fixed
 * height. Must match Tailwind's `2xl` breakpoint (96rem = 1536px at the default 16px root size).
 * /stage is built for a 1920×1080 output: the presenter sets the projector to 1080p. Below 2xl the
 * page scrolls and the leaderboard is capped at LEADERBOARD_CAP rows.
 */
const ONE_SCREEN_LAYOUT = "(min-width: 1536px)";

/**
 * Height of the leaderboard box, but only while the layout fixes it (null otherwise: show every row).
 * Below 2xl the box grows with its content, so measuring it would only feed back into itself.
 * The measured element stays mounted (the empty state renders inside it).
 */
function useFixedBoxHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [boxPx, setBoxPx] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(ONE_SCREEN_LAYOUT);
    const measure = () => setBoxPx(mq.matches ? el.clientHeight : null);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", measure);
    };
  }, []);
  return { ref, boxPx };
}

function Leaderboard({ entries, loaded }: { entries: LeaderboardEntry[]; loaded: boolean }) {
  const { ref, boxPx } = useFixedBoxHeight();
  return (
    <div ref={ref} className="h-full">
    {loaded && entries.length === 0 ? (
      <p className="text-[26px]">Nobody on the board yet.</p>
    ) : (
    <ol className="border-t-2 border-graphite">
      {entries.slice(0, rowsThatFit(entries.length, boxPx, LEADER_ROW_PX, LEADERBOARD_CAP)).map((e, i) => (
        <li key={`${i}-${e.nickname}`} className="grid h-14 grid-cols-[2.5rem_1fr_auto_4.5rem] items-center gap-3 border-b border-rule">
          <span className="on-graphite grid size-10 place-items-center rounded-md bg-graphite text-[21px] font-extrabold text-sign tabular-nums">
            {i + 1}
          </span>
          <span className="truncate text-[21px] font-semibold">{e.nickname}</span>
          <ActorBadge actor={e.actor} />
          <span className="text-right text-[26px] font-extrabold tabular-nums">{formatPercent(e.humanness)}</span>
        </li>
      ))}
    </ol>
    )}
    </div>
  );
}

function ActorBadge({ actor }: { actor: Actor | null }) {
  if (!actor) return <span />;
  const human = actor === "human";
  return (
    <span
      className={`rounded-md px-2 py-0.5 text-[15px] font-semibold whitespace-nowrap ${
        human ? "border-2 border-graphite" : "bg-graphite text-panel"
      }`}
    >
      {ACTOR_LABELS[actor]}
    </span>
  );
}

/** Single-stroke radar mark on the 24px grid (same rules as components/play/Pictogram). */
function RadarPictogram() {
  return (
    <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5l9 6.5-3.4 10.5H6.4L3 9z" />
      <path d="M12 7.5l4.5 3.5-2 5h-5l-1.5-4.5z" />
    </svg>
  );
}
