import { describe, expect, it } from "vitest";
import type { WorkspaceGraph, WorkspaceNode } from "@/lib/character/workspace/model";
import type { MonsterComponentPin } from "@/lib/monsters/composition";
import { applyPlayMutation, emptyPlayState, PlayConflict, playMutationSchema, previewSessionBackup, sessionBackup, splitPlayChanges } from "../model";
import { characterResourceTargets, monsterResourceTargets, resolveResourceLink, resourceLink } from "../resource-links";
import { readResources, resourceChange, resourceControl, resourceField, type PlayResource } from "../resources";
import { restRecoveryChanges } from "../rest-recovery";

const id = "00000000-0000-4000-8000-000000000001";
const copy = "00000000-0000-4000-8000-000000000002";
const pool: PlayResource = {
  id, name: "Seals", current: 2, maximum: 3, source: "Ledger", note: "**Prepare** fresh wax.",
  links: ["item:kit#1", "capability:ward", "effect:close", "primitive:42"],
};
const op = (baseRevision: number, next: PlayResource | null) => playMutationSchema.parse({
  opId: crypto.randomUUID(), baseRevision, changes: [next ? resourceChange(next) : { field: resourceField(id), value: null }],
});

describe("custom resources on an individual play sheet", () => {
  it.each([[0, "number"], [1, "checkbox"], [2, "circles"], [10, "circles"], [11, "number"], [undefined, "number"]] as const)("supports a maximum of %s with %s", (maximum, expected) => {
    const next = { id, name: "Seals", current: maximum ?? 12, links: [], ...(maximum !== undefined ? { maximum } : {}) };
    expect(resourceControl(maximum)).toBe(expected);
    expect(readResources(applyPlayMutation(emptyPlayState(), op(0, next)).overrides)).toEqual([next]);
  });

  it("takes just name and current, validates every assignment and rejects a rest or executable link", () => {
    const minimal = { name: "Seals", current: 0 };
    const field = resourceField(id);
    const valid = (value: unknown, key = field, source = "manual") => playMutationSchema.safeParse({
      opId: crypto.randomUUID(), baseRevision: 0, source, changes: [{ field: key, value }],
    }).success;
    expect(valid(minimal)).toBe(true);
    expect(readResources({ [field]: minimal })).toEqual([{ ...minimal, id, links: [] }]);
    expect(valid(minimal, "resource:other")).toBe(false);
    expect(valid(null, field, "short_rest")).toBe(false);
    expect(valid(minimal, field, "long_rest")).toBe(false);
    for (const invalid of [
      { name: "  " }, { current: -1 }, { maximum: -2 }, { current: 0.1 }, { maximum: 2, current: 3 },
      { current: Number.MAX_SAFE_INTEGER + 1 }, { current: Number.NaN }, { current: "1" },
      { source: "a\nb" }, { note: "x".repeat(3001) }, { refill: true }, { id: copy }, { links: ["item:kit"] },
      { links: ["item:kit#0"] }, { links: ["primitive:42", "primitive:42"] }, { links: ["https://example.invalid"] },
      { links: ["character:other"] }, { links: ["capability:ward#2"] },
    ]) expect(valid({ ...minimal, ...invalid })).toBe(false);
  });

  it("keeps charges on distinct item copies independent, rejects stale saves and forbids resurrection after deletion", () => {
    const other = { ...pool, id: copy, current: 1, links: ["item:kit#2"] };
    const created = applyPlayMutation(emptyPlayState(), op(0, pool));
    const both = applyPlayMutation(created, op(0, other));
    const changed = applyPlayMutation(both, op(1, { ...pool, current: 0 }));
    expect(readResources(changed.overrides)).toEqual([{ ...pool, current: 0 }, other]);
    expect(() => applyPlayMutation(changed, op(1, { ...pool, current: 1 }))).toThrow(PlayConflict);
    const removed = applyPlayMutation(changed, op(changed.revision, null));
    expect(readResources(removed.overrides)).toEqual([other]);
    expect(() => applyPlayMutation(removed, op(changed.revision, pool))).toThrow(PlayConflict);
    expect(readResources(emptyPlayState().overrides)).toEqual([]);
  });

  it("never spends on a toggle and never infers recovery from prose or a rest", () => {
    let state = applyPlayMutation(emptyPlayState(), op(0, { ...pool, note: "Recover on a long rest." }));
    for (const type of ["short", "long"] as const) {
      state = applyPlayMutation(state, { opId: crypto.randomUUID(), baseRevision: state.revision,
        changes: restRecoveryChanges(type, 20, 10, state.overrides), source: type === "short" ? "short_rest" : "long_rest" });
    }
    state = applyPlayMutation(state, { opId: crypto.randomUUID(), baseRevision: state.revision,
      changes: [{ field: "cap:ward", value: true }, { field: "eff:close", value: true }] });
    expect(readResources(state.overrides)[0]?.current).toBe(2);
  });

  it.each(["CHARACTER", "MONSTER_PLAY_COPY"] as const)("round trips a %s backup with large Unicode notes without exceeding the HTTP limit", kind => {
    const changes = Array.from({ length: 42 }, () => resourceChange({ ...pool, id: crypto.randomUUID(), note: "雪".repeat(2300) }));
    const batches = splitPlayChanges(changes);
    expect(batches.length).toBeGreaterThan(1);
    let state = emptyPlayState();
    for (const batch of batches) {
      state = applyPlayMutation(state, playMutationSchema.parse({ opId: crypto.randomUUID(), baseRevision: 0, changes: batch }));
    }
    const saved = JSON.parse(JSON.stringify(sessionBackup(kind, id, ["build:1"], state)));
    expect(previewSessionBackup(saved, kind, id, ["build:1"])).toEqual(state.overrides);
    expect(() => previewSessionBackup(saved, kind, copy, ["build:1"])).toThrow(/different sheet/);
    saved.overrides[resourceField(id)] = { ...pool, current: 200 };
    expect(() => previewSessionBackup(saved, kind, id, ["build:1"])).toThrow(/Invalid resource/);
  });
});

describe("links resolve only against existing sheet contents", () => {
  it("follows nested character pieces without duplicate supply paths, detached records or stale item numbers", () => {
    const nodes = ["item:kit", "heritage:guild", "capability:ward", "effect:close", "primitive:42", "primitive:99"].map(key => {
      const [kind, id] = key.split(":");
      return { key, kind, id, name: kind, data: {} } as WorkspaceNode;
    });
    const edges: Pick<WorkspaceGraph["edges"][number], "parent" | "child" | "data">[] = [
      { parent: null, child: "item:kit", data: { quantity: 2 } }, { parent: null, child: "heritage:guild" },
      { parent: "item:kit", child: "capability:ward" }, { parent: "heritage:guild", child: "capability:ward" },
      { parent: "capability:ward", child: "effect:close" }, { parent: "effect:close", child: "primitive:42" },
    ];
    const graph: WorkspaceGraph = {
      characterId: id, revision: 1, nodes,
      edges: edges.map((edge, order) => ({ ...edge, order, id: String(order), category: "ALL", isMirrored: false })),
    };
    const available = characterResourceTargets(graph);
    expect(available.map(target => target.key)).toEqual(["item:kit", "capability:ward", "effect:close", "primitive:42"]);
    const byKey = new Map(available.map(target => [target.key, target]));
    expect(resolveResourceLink(byKey, resourceLink(byKey.get("item:kit")!, 2))?.unit).toBe(2);
    expect(resolveResourceLink(byKey, "item:kit#3")).toBeNull();
    graph.edges.splice(0, 1);
    const next = new Map(characterResourceTargets(graph).map(target => [target.key, target]));
    expect(resolveResourceLink(next, pool.links[0]!)).toBeNull();
    expect(resolveResourceLink(next, "primitive:99")).toBeNull();
    expect(resolveResourceLink(next, "primitive:42")?.label).toBe("primitive");
    expect(readResources(applyPlayMutation(emptyPlayState(), op(0, pool)).overrides)).toEqual([pool]);
  });

  it("retains the saved component version and stack unit on each Bestiary copy", () => {
    const pins: MonsterComponentPin[] = ["v1", "v2"].map(versionId => ({
      key: `item:kit:${versionId}`, id: "kit", kind: "item", name: "Ledger", versionId, links: [],
    }));
    const targets = monsterResourceTargets({ componentPins: pins, references: [
      { kind: "ITEM", id: "kit", versionId: "v1", quantity: 2, isMirrored: false },
      { kind: "ITEM", id: "kit", versionId: "v2", quantity: 1, isMirrored: false },
    ] });
    const map = new Map(targets.map(target => [target.key, target]));
    expect(resolveResourceLink(map, "item:kit:v1#2")?.label).toBe("Ledger · copy 2");
    expect(resolveResourceLink(map, "item:kit:v2#2")).toBeNull();
    expect(resolveResourceLink(map, "item:kit#1")).toBeNull();
  });
});
