"use client";

import { useEffect, useState } from "react";
import { getLeaderboard, getStage, warmUp } from "@/lib/api/client";
import type { LeaderboardEntry, StageSession } from "@/lib/api/types";

export const STAGE_POLL_MS = 3000;
/** Newest finished runs asked of GET /stage (contracts §1 default). A full page means older runs exist. */
export const STAGE_LIMIT = 200;
/**
 * Top rows asked of GET /leaderboard (the server's maximum). The stage drops rows with no actor
 * (labelledEntries), so it asks for more than it shows to keep the board full.
 */
export const LEADERBOARD_LIMIT = 100;

export type StageData = { sessions: StageSession[]; leaderboard: LeaderboardEntry[] };

/**
 * GET /stage + GET /leaderboard every `intervalMs` while the tab is visible. A failed poll keeps the
 * last data and sets `reconnecting`; the next poll still runs. One request pair at a time.
 */
export function useStageData(intervalMs = STAGE_POLL_MS): { data: StageData | null; reconnecting: boolean } {
  const [data, setData] = useState<StageData | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    void warmUp(); // a sleeping server needs ~1 min; polls keep the last data meanwhile
    let alive = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      clearTimeout(timer);
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const [stage, leaderboard] = await Promise.all([getStage(STAGE_LIMIT), getLeaderboard(LEADERBOARD_LIMIT)]);
        if (!alive) return;
        setData({
          sessions: Array.isArray(stage?.sessions) ? stage.sessions : [],
          leaderboard: Array.isArray(leaderboard) ? leaderboard : [],
        });
        setReconnecting(false);
      } catch (err) {
        console.error(err);
        if (alive) setReconnecting(true);
      } finally {
        inFlight = false;
        if (alive && !document.hidden) timer = setTimeout(tick, intervalMs);
      }
    };

    // Hidden tab: the pending timer is dropped and no new one is set. Visible again: poll at once.
    const onVisibility = () => {
      if (document.hidden) clearTimeout(timer);
      else void tick();
    };

    void tick();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs]);

  return { data, reconnecting };
}
