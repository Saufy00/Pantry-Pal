import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

const BASE_DELAY_MS = 3_000;
const MAX_DELAY_MS = 60_000;

/**
 * Connects to the server-sent event stream at `/api/events` and
 * automatically invalidates React Query caches when items are
 * created, updated, or deleted on other clients.
 *
 * Reconnects with exponential backoff (3s → 60s, with jitter) so a failing
 * or restarting server isn't hammered, and stays disconnected while the tab
 * is hidden or the browser is offline. On every (re)connect it refetches,
 * so changes missed in the meantime show up.
 */
export function useRealtimeSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;
    let hasConnected = false;

    const canConnect = () =>
      !stopped && document.visibilityState === "visible" && navigator.onLine;

    function disconnect() {
      clearTimeout(retryTimer);
      es?.close();
      es = null;
    }

    function scheduleRetry() {
      const exp = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** failures);
      failures += 1;
      retryTimer = setTimeout(connect, exp / 2 + Math.random() * (exp / 2));
    }

    function connect() {
      disconnect();
      if (!canConnect()) return; // resumed by the visibility/online listeners

      const source = new EventSource("/api/events");
      es = source;

      source.addEventListener("connected", () => {
        failures = 0;
        // Catch up on anything missed while disconnected; the very first
        // connection needs no refetch (the page just loaded its data).
        if (hasConnected) queryClient.invalidateQueries();
        hasConnected = true;
      });
      const refresh = () => queryClient.invalidateQueries();
      source.addEventListener("item:created", refresh);
      source.addEventListener("item:updated", refresh);
      source.addEventListener("item:deleted", refresh);

      source.onerror = () => {
        source.close();
        if (es === source) es = null;
        scheduleRetry();
      };
    }

    const resume = () => {
      if (canConnect() && !es) {
        failures = 0;
        connect();
      }
    };
    const pause = () => {
      if (document.visibilityState === "hidden") disconnect();
    };

    const onVisibility = () => {
      pause();
      resume();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", resume);
    window.addEventListener("offline", disconnect);

    connect();

    return () => {
      stopped = true;
      disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", disconnect);
    };
  }, [queryClient]);
}
