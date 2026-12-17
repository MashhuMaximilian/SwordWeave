import type { MonsterComponentPin } from "./composition";
import type { MonsterReference } from "./model";
import type { MonsterSlot } from "./resolve";
import type { PinnedDefinition } from "./service";

export type Branch = { pin: MonsterComponentPin; reference: MonsterReference; children: Branch[]; slot?: MonsterSlot; truncated?: boolean };
/** Follow recorded edges only. A missing or ambiguous saved version never selects today's row. */
export function monsterCompositionBranches(definition: PinnedDefinition, slots: MonsterSlot[]): Branch[] {
  const byKey = new Map<string, MonsterComponentPin[]>();
  for (const pin of definition.componentPins ?? []) {
    const key = `${pin.kind}:${pin.id}`;
    const list = byKey.get(key) ?? [];
    list.push(pin);
    byKey.set(key, list);
  }
  let remaining = 5000;
  function walk(reference: MonsterReference, ancestors: string[] = []): Branch | null {
    if (--remaining < 0) return null;
    const candidates = byKey.get(`${reference.kind.toLowerCase()}:${reference.id}`) ?? [];
    const matches = reference.versionId ? candidates.filter(pin => pin.versionId === reference.versionId) : candidates;
    const fallback = matches.length > 1 ? matches.filter(pin => pin.versionId === null) : [];
    const pin = matches.length === 1 ? matches[0] : fallback.length === 1 ? fallback[0] : undefined;
    if (!pin) return null;
    const truncated = ancestors.includes(pin.key) || ancestors.length >= 24;
    const path = [...ancestors, pin.key];
    const slot = pin.kind === "primitive" ? slots.find(slot => slot.primitiveId === Number(pin.id) && slot.isMirrored === reference.isMirrored && slot.dependencyVersions?.includes(pin.key)) : undefined;
    return { pin, reference, ...(slot ? { slot } : {}), ...(truncated ? { truncated: true } : {}), children: truncated ? [] : pin.links.flatMap(link => {
      const versionId = "versionId" in link ? link.versionId : link.data["versionId"];
      const child = walk({ kind: link.kind.toUpperCase() as MonsterReference["kind"], id: String(link.id), versionId: typeof versionId === "string" ? versionId : null, quantity: reference.quantity * Number(link.data["quantity"] ?? 1), isMirrored: reference.isMirrored !== (link.data["isMirrored"] === true) }, path);
      return child ? [child] : [];
    }) };
  }
  return definition.references.flatMap(reference => { const branch = walk(reference); return branch ? [branch] : []; });
}
