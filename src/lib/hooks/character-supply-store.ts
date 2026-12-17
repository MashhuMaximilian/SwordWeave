import type { WorkspaceGraph } from "@/lib/character/workspace/model";

type Listener = () => void;
export type EquipmentChange = { characterId: string; itemId: string; equipped: boolean };
/** One verified graph and one request per mounted character, shared by all stat cards. */
export function createCharacterSupplyStore(
  load: (id: string, signal: AbortSignal) => Promise<WorkspaceGraph>,
  listen: (invalidate: (change?: EquipmentChange) => void) => () => void,
) {
  type Entry = {
    graph: WorkspaceGraph | null;
    listeners: Set<Listener>;
    controller: AbortController | null;
    dirty: boolean;
    error: string | null;
    pending: Promise<void> | null;
    stop: () => void;
  };
  const entries = new Map<string, Entry>();
  async function refresh(id: string, entry: Entry) {
    // Invalidations during a read queue exactly one trailing read. A save
    // must wait for that response, never navigate with the earlier revision.
    if (entry.pending) { entry.dirty = true; return entry.pending; }
    const controller = new AbortController();
    entry.controller = controller;
    async function read() {
      do {
        entry.dirty = false;
        try {
          const graph = await load(id, controller.signal);
          if (controller.signal.aborted || entries.get(id) !== entry) return;
          if (entry.dirty) continue;
          if (graph.characterId !== id) throw new Error("The returned workspace belongs to another character.");
          entry.graph = graph;
          entry.error = null;
        } catch (error) {
          if (controller.signal.aborted || entries.get(id) !== entry) return;
          if (entry.dirty) continue;
          // Keep the last confirmed state visible on a temporary failure.
          entry.error = error instanceof Error ? error.message : "Unable to load the character workspace.";
        }
        entry.listeners.forEach(listener => listener());
      } while (entry.dirty && entries.get(id) === entry);
      entry.controller = null;
      entry.pending = null;
    }
    entry.pending = read();
    return entry.pending;
  }
  return {
    getSnapshot: (id: string) => entries.get(id)?.graph ?? null,
    getError: (id: string) => entries.get(id)?.error ?? null,
    async reload(id: string): Promise<WorkspaceGraph> {
      const current = entries.get(id);
      if (!current) throw new Error("Reopen the sheet to reload its rules.");
      await refresh(id, current);
      if (entries.get(id) !== current || current.error || !current.graph)
        throw new Error(current.error || "The character workspace is unavailable.");
      return current.graph;
    },
    subscribe(id: string, listener: Listener) {
      if (!id) return () => {};
      let entry = entries.get(id);
      if (!entry) {
        entry = { graph: null, error: null, pending: null, listeners: new Set(), controller: null, dirty: false, stop: () => {} };
        entries.set(id, entry);
        const current = entry;
        entry.stop = listen(change => {
          if (change && change.characterId !== id) return;
          // The equip mutation has already succeeded. Apply that fact even
          // when a stale GET is in flight or the next graph fetch fails.
          if (change && current.graph) {
            current.graph = { ...current.graph, edges: current.graph.edges.map(edge =>
              !edge.parent && edge.child === `item:${change.itemId}`
                ? { ...edge, data: { ...edge.data, equipped: change.equipped } } : edge) };
            current.listeners.forEach(listener => listener());
          }
          void refresh(id, current);
        });
        void refresh(id, entry);
      }
      entry.listeners.add(listener);
      const current = entry;
      return () => {
        current.listeners.delete(listener);
        // React StrictMode immediately subscribes again. Keep the in-flight request
        // through that cycle, but never retain private graphs after leaving the sheet.
        queueMicrotask(() => {
          if (current.listeners.size || entries.get(id) !== current) return;
          entries.delete(id);
          current.stop();
          current.controller?.abort();
        });
      };
    },
  };
}
