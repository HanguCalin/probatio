"use client";

import { useSyncExternalStore } from "react";

// X-ray mode for the audience: `?xray=1` in the URL, or Alt+Shift+X to toggle.
let toggled: boolean | null = null;
const listeners = new Set<() => void>();

function snapshot(): boolean {
  return toggled ?? new URLSearchParams(window.location.search).get("xray") === "1";
}

function onKey(e: KeyboardEvent) {
  if (e.altKey && e.shiftKey && e.code === "KeyX") {
    toggled = !snapshot();
    listeners.forEach((l) => l());
  }
}

// One window listener however many components read the mode.
function subscribe(cb: () => void) {
  if (listeners.size === 0) window.addEventListener("keydown", onKey);
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0) window.removeEventListener("keydown", onKey);
  };
}

export function useXray(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
