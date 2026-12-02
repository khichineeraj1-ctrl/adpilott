"use client";

import { useSyncExternalStore } from "react";

/**
 * Small browser-side store for the reporting date range and for which
 * recommendations have been actioned. Kept in localStorage for now; this is
 * the piece to move to a database once there are user accounts.
 */

export type RecStatus = "applied" | "dismissed";
interface State {
  /** Preset length in days, used when no custom range is set. */
  range: number;
  /** A hand-picked range, as YYYY-MM-DD dates (inclusive). */
  custom?: { from: string; to: string } | null;
  statuses: Record<string, RecStatus>;
}

const KEY = "adpilot:v1";
const DEFAULT: State = { range: 30, statuses: {} };
const listeners = new Set<() => void>();
let state: State | null = null;

function read(): State {
  if (!state) {
    try {
      state = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      state = DEFAULT;
    }
  }
  return state!;
}

function write(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable (private mode); the session still works.
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStore() {
  return useSyncExternalStore(subscribe, read, () => DEFAULT);
}

export function setRange(range: number) {
  write({ ...read(), range, custom: null });
}

export function setCustomRange(from: string, to: string) {
  write({ ...read(), custom: { from, to } });
}

export function setRecStatus(id: string, status: RecStatus | null) {
  const statuses = { ...read().statuses };
  if (status) statuses[id] = status;
  else delete statuses[id];
  write({ ...read(), statuses });
}
