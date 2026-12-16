/** Only schedule a new check once the previous read has finished.
 * An explicit refresh during a pending read queues one fresh request. */
export function scheduleRoster(
  fetchRoster: (signal: AbortSignal, force: boolean) => Promise<boolean>,
  available = () => navigator.onLine && document.visibilityState === "visible",
) {
  let timer: ReturnType<typeof setTimeout>;
  const controller = new AbortController();
  let interval = 20000, pending = false, again = false;
  function schedule(ms: number, force = false) {
    clearTimeout(timer);
    if (!controller.signal.aborted && available()) timer = setTimeout(() => void poll(force), ms);
  }
  async function poll(force: boolean) {
    if (!available() || controller.signal.aborted) return;
    if (pending) { again = true; return; }
    pending = true;
    try {
      const changed = await fetchRoster(controller.signal, force);
      interval = changed || force ? 20000 : Math.min(interval * 2, 60000);
    } finally {
      pending = false;
      schedule(again ? 0 : interval, again);
      again = false;
    }
  }
  const wake = () => { interval = 20000; schedule(0); };
  window.addEventListener("focus", wake);
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", wake);
  schedule(0);
  return {
    refresh: (delay = 0) => {
      if (pending) again = true;
      else schedule(delay, true);
    },
    stop: () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    },
  };
}
