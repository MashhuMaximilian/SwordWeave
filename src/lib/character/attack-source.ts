import { isDieRule, type AttackSource } from "@/lib/engine/attack-output";
import type { AccessRestriction } from "./consequences/types";
import { effectiveAvailability, supplyPaths, type EntityKey, type SupplyPath, type WorkspaceGraph } from "./workspace/model";

type Link = {
  primitiveId: number;
  instanceId?: string;
  isMirrored: boolean;
  isToggledOff?: boolean;
  primitive: {
    name: string;
    category: string;
    mechanicalRule?: unknown;
    mechanicalOutputText?: string | null | undefined;
  };
};

/** Keep the item or composition on the choice. Two copies of a permission
 * may have very different scopes. An inactive path cannot supply a die. */
export function characterAttackSource(
  link: Link,
  index: number,
  paths: readonly SupplyPath[],
  names: ReadonlyMap<EntityKey, string>,
): AttackSource {
  const sources = paths.map(p => p.nodes.slice(0, -1).map(k =>
    (k.startsWith("item:") ? "Item · " : "") + (names.get(k) || k.split(":")[0])
  ).join(" → ") || "Direct");
  return {
    key: link.instanceId ?? `${link.primitiveId}:${index}`,
    name: link.primitive.name,
    primitiveId: link.primitiveId,
    category: link.primitive.category,
    rule: link.primitive.mechanicalRule,
    text: link.primitive.mechanicalOutputText,
    inactive: link.isToggledOff || !paths.length,
    mirrored: link.isMirrored,
    source: [...new Set(sources)].join(" / "),
  };
}

export function attackToggles(overrides: Readonly<Record<string, unknown>>) {
  const activeItems = new Set<string>();
  const offCapabilities = new Set<string>();
  const offEffects = new Set<string>();
  for (const [field, value] of Object.entries(overrides)) {
    if (value !== true) continue;
    if (field.startsWith("itemcap:")) activeItems.add(field);
    else if (field.startsWith("cap:")) offCapabilities.add(field.slice(4));
    else if (field.startsWith("eff:")) offEffects.add(field.slice(4));
  }
  return { activeItems, offCapabilities, offEffects };
}

/** Item-only permissions are not character purchases. Resolve each distinct
 * equipped item's own pin and toggles. Two copies can identify different
 * versions even when a character has only one materialized purchase. */
export function itemAttackSources(
  graph: WorkspaceGraph,
  links: readonly {
    primitiveId: number;
    originItemId?: string | null;
    versionId?: string | null;
    isMirrored?: boolean;
    isToggledOff?: boolean;
  }[],
  restrictions: readonly AccessRestriction[],
  offCapabilities?: ReadonlySet<string>,
  offEffects?: ReadonlySet<string>,
  activeItems?: ReadonlySet<string>,
): AttackSource[] {
  const names = new Map(graph.nodes.map(n => [n.key, n.name]));
  const result: AttackSource[] = [];
  for (const node of graph.nodes) {
    if (node.kind !== "primitive") continue;
    const variants = node.data["workspaceRuleVariants"];
    const choices: Record<string, unknown>[] = Array.isArray(variants) ? variants : [];
    const interesting = [node.data, ...choices].some(d =>
      isDieRule(d["category"], d["mechanicalRule"]) || d["category"] === "ACTION_ECONOMY");
    if (!interesting) continue;
    const paths = supplyPaths(graph, node.key).filter(path => path.item && path.edges.every(e => !e.isMirrored));
    const { availablePaths } = effectiveAvailability(node.key, paths, restrictions, offCapabilities, offEffects, activeItems);
    for (const path of availablePaths) {
      const pin = path.edges.at(-1)?.versionId ?? node.versionId;
      const itemId = path.nodes[0]!.slice("item:".length);
      // A switched-off instance must not come back through the graph fallback.
      if (links.some(link => link.primitiveId === Number(node.id) && link.originItemId === itemId &&
        !link.isMirrored && link.isToggledOff && (!pin || !link.versionId || pin === link.versionId))) continue;
      const data = !node.data["workspaceVersionIssue"] && (!pin || pin === node.versionId)
        ? node.data : choices.find(d => d["versionId"] === pin);
      const key = "gear/" + path.edges.map(e => e.id).join("/") + "/" + (pin ?? node.id);
      if (!data || path.nodes.slice(0, -1).some(k => graph.nodes.find(n => n.key === k)?.data["workspaceVersionIssue"])) {
        result.push({ key, category: "INTENSITY_DICE", name: node.name, source: names.get(path.nodes[0]!),
          text: "Check the item’s pinned version before using this rule." });
        continue;
      }
      result.push(characterAttackSource({ instanceId: key, primitiveId: Number(node.id),
        primitive: { name: String(data["name"] ?? node.name), category: String(data["category"] ?? ""),
          mechanicalRule: data["mechanicalRule"], mechanicalOutputText: String(data["mechanicalOutputText"] ?? "") },
        isMirrored: false,
      }, 0, [path], names));
    }
  }
  return result;
}
