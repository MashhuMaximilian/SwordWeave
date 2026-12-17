import { describe, expect, it } from "vitest";
import { attackAccess } from "@/lib/engine/attack-output";
import { attackToggles, characterAttackSource, itemAttackSources } from "../attack-source";
import { effectiveAvailability, instanceSupplyPaths, type EntityKey, type WorkspaceEdge, type WorkspaceGraph, type WorkspaceNode } from "../workspace/model";
import { compositionRow } from "../workspace/composition-row";
import { resolvePinnedNode } from "../workspace/pinned-versions";

const rule = (die: string) => ({
  name: "Lantern light", category: "INTENSITY_DICE",
  mechanicalRule: { family: "DICE", bindings: { dice: "1" + die } },
  mechanicalOutputText: "Unlock [1" + die + "] damage or healing output.",
});
const red = rule("d6");
const blue = rule("d8");
const { row } = resolvePinnedNode("primitive", { row: blue, links: [], versions: [
  { id: "red", number: 1, latest: false, deltaKind: "FULL", snapshot: red },
  { id: "blue", number: 2, latest: true, deltaKind: "FULL", snapshot: blue },
] }, ["red", "blue"]);

function node(key: EntityKey, data = {}): WorkspaceNode {
  const [kind, id] = key.split(":");
  return { key, kind: kind as WorkspaceNode["kind"], id: id!, name: id! + " lamp", bu: 2,
    versionId: null, latestVersionId: null, userId: null, description: "", data };
}
function edge(parent: EntityKey | null, child: EntityKey, versionId?: string, equipped = true): WorkspaceEdge {
  return { id: [parent, child].join("/"), parent, child, category: "ITEM", order: 0,
    isMirrored: false, versionId: versionId ?? null, data: { equipped } };
}
const graph: WorkspaceGraph = {
  characterId: "test", revision: 1, nodes: [node("primitive:1", row), node("item:red"), node("item:blue")],
  edges: [edge(null, "item:red", undefined, false), edge("item:red", "primitive:1", "red"),
    edge(null, "item:blue"), edge("item:blue", "primitive:1", "blue")],
};
const original = { primitiveId: 1, versionId: "red", isMirrored: false, originItemId: "red" };

it("retains a stable primitive target for controls in the damage guide", () => {
  const grant = characterAttackSource({ instanceId: "slot", primitiveId: 8123,
    isMirrored: false, primitive: red }, 0,
    [{ nodes: ["primitive:8123"], edges: [], item: false }], new Map());
  expect(attackAccess([grant]).dice[0]).toMatchObject({ key: "slot", primitiveId: 8123, die: "d6" });
});

describe("eligible item-bound attacks", () => {
  it("uses each item's explicit pin without borrowing a different grant from an unequipped item", () => {
    const paths = instanceSupplyPaths(graph, original);
    expect(effectiveAvailability("primitive:1", paths, []).availablePaths).toHaveLength(0);
    const access = attackAccess(itemAttackSources(graph, [original], []));
    expect(access.dice.map(d => d.die)).toEqual(["d8"]);
    expect(access.dice[0]?.label).toContain("blue lamp");
    expect(access.dice[0]?.label).not.toContain("red lamp");
    const both = { ...graph, edges: [edge(null, "item:red"), ...graph.edges.slice(1)] };
    expect(attackAccess(itemAttackSources(both, [original], [])).dice.map(d => d.die)).toEqual(["d6", "d8"]);
  });
  it("keeps nested sheet previews on the exact historical rule and carries the mirror flag", () => {
    const preview = compositionRow(graph, graph.nodes[1]!);
    expect(preview["primitiveLinks"]).toMatchObject([{ primitiveId: 1, versionId: "red",
      primitive: { mechanicalOutputText: red.mechanicalOutputText }, isMirrored: false }]);
    const mirrored = { ...graph, edges: graph.edges.map(e => e.parent === "item:blue" ? { ...e, isMirrored: true } : e) };
    expect(compositionRow(mirrored, graph.nodes[2]!)["primitiveLinks"]).toMatchObject([{ primitiveId: 1, versionId: "blue",
      primitive: { mechanicalOutputText: blue.mechanicalOutputText }, isMirrored: true }]);
  });
  it("keeps a missing pin for review, suppresses mirrored copies, restrictions and disabled rows", () => {
    const altered = (extra: Partial<WorkspaceEdge>) => ({ ...graph, edges: graph.edges.map(e =>
      e.parent === "item:blue" ? { ...e, ...extra } : e) });
    expect(attackAccess(itemAttackSources(altered({ versionId: "missing" }), [], [])).review).toHaveLength(1);
    expect(itemAttackSources(altered({ isMirrored: true }), [], [])).toHaveLength(0);
    expect(itemAttackSources(graph, [], [{ kind: "primitive", entityId: "1", reason: "Doused" }])).toHaveLength(0);
    expect(itemAttackSources(graph, [{ ...original, originItemId: "blue", versionId: "blue", isToggledOff: true }], [])).toHaveLength(0);
  });
  it("keeps item toggle identities separate from each other and from global off toggles", () => {
    const nested = { ...graph, nodes: [...graph.nodes, node("capability:glow"), node("effect:spark")],
      edges: [edge(null, "item:red"), edge(null, "item:blue"), edge("item:red", "capability:glow"),
        edge("item:blue", "capability:glow"), edge("capability:glow", "effect:spark"), edge("effect:spark", "primitive:1", "blue")] };
    const read = (o: Record<string, unknown>) => {
      const t = attackToggles(o);
      return attackAccess(itemAttackSources(nested, [], [], t.offCapabilities, t.offEffects, t.activeItems)).dice;
    };
    expect(read({})).toHaveLength(0);
    const active = { "itemcap:blue:glow": true, "cap:glow": true, "itemcap:red:glow": false };
    expect(read(active).map(d => d.label)).toEqual([expect.stringContaining("blue lamp")]);
    expect(read({ ...active, "eff:spark": true })).toHaveLength(0);
    expect(read({ ...active, "itemcap:red:glow": true })).toHaveLength(2);
  });
});
