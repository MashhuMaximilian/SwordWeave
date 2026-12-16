import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduleRoster } from "../poll-schedule";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("visible encounter roster reads", () => {
  it("backs off to one compact check per minute and stops in the background", async () => {
    let visible = true;
    const fetch = vi.fn(async (_signal: AbortSignal, _force: boolean) => false).mockResolvedValueOnce(true);
    const poll = scheduleRoster(fetch, () => visible);
    try {
      await vi.advanceTimersByTimeAsync(3600000);
      // Initial full read, 20s, 60s, then each minute through minute 60.
      expect(fetch).toHaveBeenCalledTimes(62);
      visible = false;
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(3600000);
      expect(fetch).toHaveBeenCalledTimes(62);
      visible = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(63);
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(64);
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(65);
    } finally { poll.stop(); }
    expect(fetch.mock.calls[0]?.[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).toHaveBeenCalledTimes(65);
  });

  it("coalesces overlapping saves while retaining a refresh after the in-flight read", async () => {
    let finish!: (changed: boolean) => void;
    const read = new Promise<boolean>(resolve => { finish = resolve; });
    const fetch = vi.fn(async (_signal: AbortSignal, _force: boolean) => false).mockReturnValueOnce(read);
    const poll = scheduleRoster(fetch, () => true);
    try {
      await vi.advanceTimersByTimeAsync(1);
      poll.refresh(350);
      poll.refresh(350);
      await vi.advanceTimersByTimeAsync(60000);
      expect(fetch).toHaveBeenCalledTimes(1);
      finish(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls[1]?.[1]).toBe(true);
    } finally { poll.stop(); }
  });
});
