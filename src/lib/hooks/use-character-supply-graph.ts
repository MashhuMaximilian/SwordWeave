"use client";
import { useCharacterReadOnly, useReadOnlyGraph } from "@/components/characters/character-read-only";
import { useCallback, useSyncExternalStore } from "react";
import { createCharacterSupplyStore } from "./character-supply-store";

const store = createCharacterSupplyStore(async (id, signal) => {
  const response = await fetch(`/api/characters/${id}/workspace`, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Unable to load character supply graph.");
  return response.json();
}, invalidate => {
  function changed(event: Event) {
    const detail = event instanceof CustomEvent ? event.detail : undefined;
    if (detail?.source === "workspace-refresh") return;
    invalidate(typeof detail?.characterId === "string" && typeof detail.itemId === "string" &&
      typeof detail.equipped === "boolean" ? detail : undefined);
  }
  window.addEventListener("sw:workspace-changed", changed);
  return () => window.removeEventListener("sw:workspace-changed", changed);
});
const serverSnapshot = () => null;

export function useCharacterSupplyGraph(characterId?: string) {
  const readOnly = useCharacterReadOnly();
  const savedGraph = useReadOnlyGraph();
  const subscribe = useCallback((listener: () => void) => readOnly || !characterId ? () => {} : store.subscribe(characterId, listener), [characterId, readOnly]);
  const snapshot = useCallback(() => readOnly || !characterId ? null : store.getSnapshot(characterId), [characterId, readOnly]);
  const graph = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return readOnly ? savedGraph : graph;
}

/** Use the same revision as the roller, item cards and previews. An anonymous
 * reader uses only the graph supplied by the page's permission-checked loader. */
export function useSheetWorkspace(characterId: string) {
  const readOnly = useCharacterReadOnly();
  const graph = useCharacterSupplyGraph(characterId);
  const subscribe = useCallback((listener: () => void) => readOnly ? () => {} : store.subscribe(characterId, listener), [characterId, readOnly]);
  const error = useSyncExternalStore(subscribe, () => readOnly ? null : store.getError(characterId), serverSnapshot);
  const reload = async () => {
    if (!readOnly) return store.reload(characterId);
    if (!graph) throw new Error("This character preview is unavailable.");
    return graph;
  };
  return { graph, error, reload };
}
