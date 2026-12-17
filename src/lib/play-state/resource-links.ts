import type { WorkspaceGraph } from "@/lib/character/workspace/model";
import type { PinnedDefinition } from "@/lib/monsters/service";

/** Names and stable local keys from the sheet the player already has access to.
 * Never dereference a stored key to look up a missing or private definition. */
export type ResourceTarget = { key: string; name: string; quantity?: number };
function quantity(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

export function characterResourceTargets(graph: Pick<WorkspaceGraph, "nodes" | "edges">): ResourceTarget[] {
  const edges = new Map<string | null, typeof graph.edges>();
  for (const edge of graph.edges) {
    if (!edges.has(edge.parent)) edges.set(edge.parent, []);
    edges.get(edge.parent)!.push(edge);
  }
  // Workspace previews can contain detached definitions. Walk only active roots.
  const available = new Map<string, number>();
  const pending = [...edges.get(null) ?? []];
  for (const edge of pending) {
    if (available.has(edge.child)) continue;
    available.set(edge.child, quantity(edge.data?.["quantity"]));
    pending.push(...edges.get(edge.child) ?? []);
  }
  return graph.nodes.flatMap(({ key, kind, name }) => {
    if (!available.has(key) || kind === "heritage") return [];
    return [{ key, name, ...(kind === "item" ? { quantity: available.get(key)! } : {}) }];
  });
}

export function monsterResourceTargets(definition: Pick<PinnedDefinition, "componentPins" | "references" | "resolvedSlots">): ResourceTarget[] {
  const items = definition.references.filter(ref => ref.kind === "ITEM");
  const count = (id: string, version?: string | null) => items
    .filter(ref => ref.id === id && (!version || !ref.versionId || ref.versionId === version))
    .reduce((sum, ref) => sum + quantity(ref.quantity), 0);
  if (definition.componentPins?.length) {
    return definition.componentPins.flatMap(({ key, kind, id, name, versionId }) => {
      if (kind === "heritage") return [];
      if (kind !== "item") return [{ key, name }];
      const copies = count(id, versionId);
      return copies ? [{ key, name, quantity: copies }] : [];
    });
  }
  // Older copies can have saved supply paths without component pins.
  const targets = new Map<string, ResourceTarget>();
  for (const slot of definition.resolvedSlots ?? []) {
    const key = `primitive:${slot.primitiveId}`;
    targets.set(key, { key, name: slot.name });
    for (const [k, name] of Object.entries(slot.supplyNames ?? {})) {
      if (k.startsWith("item:")) {
        const copies = count(k.slice(5));
        if (copies) targets.set(k, { key: k, name, quantity: copies });
      } else if (/^(primitive|capability|effect):/.test(k)) targets.set(k, { key: k, name });
    }
  }
  return [...targets.values()];
}

/** Units in a stack have stable numbers, independent of sort order or names.
 * If quantity drops we keep higher numbers as unavailable until explicitly unlinked. */
export function resourceLink(target: ResourceTarget, unit = 1): string {
  return target.quantity === undefined ? target.key : `${target.key}#${unit}`;
}
export function resolveResourceLink(targets: ReadonlyMap<string, ResourceTarget>, link: string) {
  const [key, unit] = link.split("#");
  const target = targets.get(key!);
  if (!target) return null;
  if (target.quantity === undefined) return unit === undefined ? { key: target.key, label: target.name } : null;
  const number = Number(unit);
  if (!Number.isSafeInteger(number) || number < 1 || number > target.quantity) return null;
  return { key: target.key, label: `${target.name} · copy ${number}`, unit: number };
}
