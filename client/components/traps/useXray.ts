"use client";

import { useSyncExternalStore } from "react";

// X-ray mode for the audience: `?xray=1` in the URL, Alt+Shift+X, or the presenter's button (setXray).
let toggled: boolean | null = null;
const listeners = new Set<() => void>();

function snapshot(): boolean {
  return toggled ?? new URLSearchParams(window.location.search).get("xray") === "1";
}

/** Sets the mode from a control (the presenter's button); the same state the shortcut toggles. */
export function setXray(on: boolean) {
  toggled = on;
  listeners.forEach((l) => l());
}

/** Back to what the URL says (?xray=1 or off): a new agent run must not start with traps on show. */
export function resetXray() {
  toggled = null;
  listeners.forEach((l) => l());
}

function onKey(e: KeyboardEvent) {
  if (e.altKey && e.shiftKey && e.code === "KeyX") setXray(!snapshot());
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
