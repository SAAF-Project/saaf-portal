"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchJson } from "../../../lib/fetch-json";
import type { LivingMapPayload } from "./types";

// The Living Map data for the view and for the side panel. Both ask, but a page load makes one request: an answer is
// shared for a minute (the server itself reads GitHub at most about once a minute), a failed one is not kept.
const SHARE_MS = 60_000;
let memo: { at: number; value: Promise<LivingMapPayload | null> } | null = null;

export function fetchLivingMap(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<LivingMapPayload | null> {
  if (memo && now() - memo.at < SHARE_MS) return memo.value;
  const value = fetchJson<LivingMapPayload>("/api/living-map", fetchImpl);
  const entry = { at: now(), value };
  memo = entry;
  void value.then((answer) => {
    if (!answer && memo === entry) memo = null;
  });
  return value;
}

/** For tests: forget the shared answer. */
export function resetLivingMapFetch(): void {
  memo = null;
}

/** `loaded` turns true after the first answer or failure; `payload` stays null when the server said no or did not answer. */
export function useLivingMap(enabled = true): { payload: LivingMapPayload | null; loaded: boolean; reload: () => void } {
  const [state, setState] = useState<{ payload: LivingMapPayload | null; loaded: boolean }>({ payload: null, loaded: false });
  const [attempt, setAttempt] = useState(0);
  /** Ask again (after a failure; a failed answer is never kept, so this reaches the server). */
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loaded: false }));
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchLivingMap().then((payload) => {
      if (alive) setState({ payload, loaded: true });
    });
    return () => {
      alive = false;
    };
  }, [enabled, attempt]);
  return { ...state, reload };
}
