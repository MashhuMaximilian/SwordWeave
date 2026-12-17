import { describe, expect, it, vi } from "vitest";
import { createCharacterSupplyStore } from "../character-supply-store";
import type { WorkspaceGraph } from "@/lib/character/workspace/model";
const graph = (id: string) => ({ characterId: id } as WorkspaceGraph);
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };

describe("shared character supply graph", () => {
  it("shares one request and result across all mounted resolver consumers", async () => {
    const load = vi.fn(async (id: string) => graph(id));
    const store = createCharacterSupplyStore(load, () => () => {});
    const first = vi.fn(); const second = vi.fn();
    const a = store.subscribe("a", first); const b = store.subscribe("a", second);
    await tick();
    expect(load).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1); expect(second).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot("a")?.characterId).toBe("a");
    a(); b(); await tick();
    expect(store.getSnapshot("a")).toBeNull();
  });
  it("coalesces invalidations during a request into one trailing refresh", async () => {
    let invalidate = () => {};
    const resolvers: ((value: WorkspaceGraph) => void)[] = [];
    const load = vi.fn(() => new Promise<WorkspaceGraph>(resolve => resolvers.push(resolve)));
    const store = createCharacterSupplyStore(load, cb => { invalidate = cb; return () => {}; });
    const stop = store.subscribe("a", () => {});
    invalidate(); invalidate(); invalidate();
    expect(load).toHaveBeenCalledTimes(1);
    resolvers[0]!(graph("a")); await tick();
    expect(load).toHaveBeenCalledTimes(2);
    resolvers[1]!(graph("a")); await tick();
    expect(load).toHaveBeenCalledTimes(2);
    stop(); await tick();
  });
  it("waits for the later revision when saving during the initial read", async () => {
    const queue: Array<(value: WorkspaceGraph) => void> = [];
    const load = vi.fn(() => new Promise<WorkspaceGraph>(resolve => queue.push(resolve)));
    const store = createCharacterSupplyStore(load, () => () => {});
    const stop = store.subscribe("a", () => {});
    const actual = store.reload("a");
    queue[0]!({ ...graph("a"), revision: 1 });
    await tick();
    expect(store.getSnapshot("a")).toBeNull();
    queue[1]!({ ...graph("a"), revision: 2 });
    expect((await actual).revision).toBe(2);
    expect(store.getSnapshot("a")?.revision).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
    stop();
  });

  it("reports failed and mismatched refreshes to the editor and supports retry", async () => {
    const load = vi.fn(async () => graph("a"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(graph("b"));
    const store = createCharacterSupplyStore(load, () => () => {});
    const stop = store.subscribe("a", () => {});
    await tick();
    expect(store.getError("a")).toBe("offline");
    await expect(store.reload("a")).rejects.toThrow("another character");
    expect(store.getSnapshot("a")).toBeNull();
    expect(await store.reload("a")).toEqual(graph("a"));
    expect(store.getError("a")).toBeNull();
    stop();
  });

  it("survives StrictMode resubscribe and aborts after the final unmount", async () => {
    const load = vi.fn((_id: string, _signal: AbortSignal) => new Promise<WorkspaceGraph>(() => {}));
    const detach = vi.fn();
    const store = createCharacterSupplyStore(load, () => detach);
    store.subscribe("a", () => {})();
    const stop = store.subscribe("a", () => {});
    await tick(); expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]![1].aborted).toBe(false);
    stop(); await tick();
    expect(load.mock.calls[0]![1].aborted).toBe(true); expect(detach).toHaveBeenCalledTimes(1);
  });
  it("keeps a confirmed unequip across a stale response or failed refresh on the mounted sheet", async () => {
    type Change = import("../character-supply-store").EquipmentChange;
    let invalidate: (change?: Change) => void = () => {};
    const equipped = { ...graph("a"), edges: [{ id: "root", parent: null, child: "item:red",
      order: 0, category: "ITEM", data: { equipped: true }, isMirrored: false }] } as WorkspaceGraph;
    let finish: (g: WorkspaceGraph) => void = () => {};
    const load = vi.fn(async () => equipped).mockResolvedValueOnce(equipped)
      .mockImplementationOnce(() => new Promise<WorkspaceGraph>(resolve => { finish = resolve; }))
      .mockRejectedValueOnce(new Error("offline"));
    const store = createCharacterSupplyStore(load, cb => { invalidate = cb; return () => {}; });
    const close = store.subscribe("a", () => {});
    await tick();
    invalidate({ characterId: "b", itemId: "red", equipped: false });
    expect(load).toHaveBeenCalledTimes(1);
    invalidate();
    invalidate({ characterId: "a", itemId: "red", equipped: false });
    const current = () => store.getSnapshot("a")?.edges[0]?.data?.["equipped"];
    expect(current()).toBe(false);
    finish(equipped); await tick(); await tick();
    expect(current()).toBe(false);
    close();
  });
  it("isolates characters and retains the last verified result on failure", async () => {
    let invalidate = () => {};
    const load = vi.fn(async (id: string) => graph(id));
    const store = createCharacterSupplyStore(load, cb => { invalidate = cb; return () => {}; });
    const stop = store.subscribe("a", () => {}); await tick();
    expect(store.getSnapshot("b")).toBeNull();
    load.mockRejectedValueOnce(new Error("offline")); invalidate(); await tick();
    expect(store.getSnapshot("a")?.characterId).toBe("a");
    stop(); await tick();
  });
});
