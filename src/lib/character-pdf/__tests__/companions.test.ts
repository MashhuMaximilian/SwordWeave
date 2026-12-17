import { describe, expect, it, vi } from "vitest";
import type { ConsequenceOccurrence } from "@/lib/character/consequences/types";
import { monsterDefinitionSchema } from "@/lib/monsters/model";
import type { PinnedDefinition } from "@/lib/monsters/service";
import type { MonsterSlot } from "@/lib/monsters/resolve";

const mocks = vi.hoisted(() => ({ list: vi.fn(), definition: vi.fn(), composition: vi.fn() }));
vi.mock("@/lib/character/companions", () => ({ listOwnerCharacterCompanionCopies: mocks.list }));
vi.mock("@/lib/monsters/copy-definition", () => ({ monsterCopyDefinition: mocks.definition }));
vi.mock("@/lib/monsters/composition", () => ({ resolveMonsterComposition: mocks.composition }));
import { createCharacterPdfCompanion, loadCharacterPdfCompanions } from "../companions";

const definition = monsterDefinitionSchema.parse({ name: "Scout", budget: 25, attributes: { physical: 3, mental: 0, magical: 0 } });
const copy = { id: "first", name: "Fern", templateId: "scout-template", templateVersion: 2, templateVersionId: "pinned-scout", currentVitality: 13 };
const consequence: ConsequenceOccurrence = { id: "leg", title: "Splintered leg", description: "Move with **care**.", durationTier: "short_rest",
  tags: [], modifiers: [], active: true, createdAt: 1, source: "custom", status: "active" };

describe("companion PDF data", () => {
  it("projects saved active consequences and resolved figures without raw override records", () => {
    const value = createCharacterPdfCompanion(copy, definition, [], { baselineVitality: 22, currentVitality: 3,
      "consequence:leg": consequence, "consequence:healed": { ...consequence, id: "healed", title: "Healed", status: "resolved" },
      "consequence:disabled": { ...consequence, id: "disabled", title: "Disabled", manualOverride: false } });
    expect(value).toMatchObject({ name: "Fern", templateName: "Scout", templateVersion: 2, vitality: { current: 3, max: 22 },
      consequences: [{ title: "Splintered leg", description: "Move with **care**.", duration: "Until short rest" }] });
    expect(value).not.toHaveProperty("overrides");
    expect(value).not.toHaveProperty("id");
    expect(value.consequences).toHaveLength(1);
  });

  it.each(["CREWED", "MIXED", "INDEPENDENT"] as const)("prints %s vehicle functions and resources with the right acting PB", operation => {
    const vehicle = monsterDefinitionSchema.parse({
      name: "Reed ferry", budget: 150, attributes: { physical: 5, mental: 2, magical: 1 },
      profile: {
        nature: "VEHICLE", roles: ["MOUNT", "COMPANION"], operation,
        ...(operation !== "CREWED" ? { autonomy: "The bell sounds when fog reaches the deck." } : {}),
        crew: 1, passengers: 4, load: 30, requirements: "A pilot must hold the tiller.",
        resolution: "The pilot rolls to cross the shallows.", movement: "Drift downstream when idle.",
        damage: "Record the leak on the hull.", occupants: "Those on deck risk losing their footing.",
        loss: "A split oar stops steering.", repair: "Patch the joint at a dry landing.",
      },
    });
    const output: MonsterSlot = { primitiveId: 7, name: "Wake", category: "INTENSITY_DICE",
      mechanicalRule: { family: "DICE", bindings: { dice: "1d6" } },
      mechanicalDescription: "Unlock [1d6] damage or healing output.",
      isMirrored: false, isMirrorable: false, mirrorVector: null, originHeritageId: null,
      originEffectId: null, originCapabilityId: null, buCost: 2, quantity: 1, dependencyKey: "wake", item: false,
      hardModifiers: [] };
    const result = createCharacterPdfCompanion({ ...copy, name: "Low Water" }, vehicle, [output], {
      currentVitality: 11,
      "resource:b6c1375e-accc-4bcf-9078-d0742f53dc5b": {
        name: "Spare seals", current: 1, maximum: 3, source: "Pilot’s bag",
        note: "Replace at the next port.", links: ["primitive:7", "item:lost#1"],
      },
    });
    expect(result.identity).toContain("Vehicle");
    expect(result).toMatchObject({ vehicle: true, baseBudget: 150 });
    expect(result.operationNotes).toContain("Crew 1 · Passengers 4 · Cargo 30 Load");
    const notes = result.operationNotes!.join(" ");
    for (const phrase of ["hold the tiller", "cross the shallows", "Drift downstream", "the leak",
      "their footing", "split oar", "Patch the joint"]) expect(notes).toContain(phrase);
    expect(notes.includes("bell sounds")).toBe(operation !== "CREWED");
    if (operation === "INDEPENDENT") expect(result.attacks?.summary).toContain("4d6");
    else {
      expect(result.attacks?.summary).toContain("acting PB");
      expect(result.attacks?.lines.join(" ")).not.toContain("4d6");
      expect(notes).toContain("operator");
    }
    expect(result.resources).toEqual([{ name: "Spare seals", amount: "1 / 3", source: "Pilot’s bag",
      note: "Replace at the next port.", links: ["Wake", "Link no longer on this sheet"] }]);
    expect(JSON.stringify(result)).not.toContain("item:lost");
  });

  it("matches the play sheet's automatic conditions at the saved Vitality", () => {
    const slot: MonsterSlot = { primitiveId: 1, name: "Cornered", category: "METRIC", isMirrored: false, isMirrorable: true,
      mirrorVector: null, originHeritageId: null, originEffectId: null, originCapabilityId: null, buCost: 4, quantity: 1, dependencyKey: "p1", item: false,
      hardModifiers: [{ kind: "modify", target: "attack_bonus", operation: "add", value: 2, stacking: "stack",
        condition: { kind: "preset", presetKey: "actor-below-half-hp", customTags: [] } }] };
    const low = createCharacterPdfCompanion(copy, definition, [slot], { currentVitality: 2 });
    const full = createCharacterPdfCompanion(copy, definition, [slot], {});
    expect(low.attackBonus).toBe(full.attackBonus + 2);
    expect(low.consequences[0]?.title).toBe("Cornered condition");
    expect(full.consequences).toHaveLength(0);
  });

  it("prints the saved nesting and fallback names without using a newer version or other private fields", () => {
    const saved: PinnedDefinition = {
      ...definition,
      references: [
        { kind: "CAPABILITY", id: "c", versionId: "first", quantity: 1, isMirrored: false },
        { kind: "ITEM", id: "lamp", versionId: "missing", quantity: 2, isMirrored: false },
      ],
      componentPins: [
        { kind: "capability", id: "c", key: "capability:c:first", name: "Signal", versionId: "first",
          links: [{ kind: "effect", id: "e", data: { versionId: null, quantity: 2 } }] },
        { kind: "effect", id: "e", key: "effect:e:unpublished", versionId: null, name: "", links: [],
          fallback: { name: "Beacon", narrativeDescription: "A brief glow.", dmNotes: "PRIVATE_NOTE" } },
        { kind: "item", id: "lamp", key: "item:lamp:v2", name: "Later lamp", versionId: "v2", links: [] },
      ],
    };
    const { components } = createCharacterPdfCompanion(copy, saved, [], {});
    expect(components.map(r => [r.kind, r.name, r.quantity])).toEqual([
      ["capability", "Signal", 1], ["effect", "Beacon", 2], ["item", "Unresolved saved item", 2],
    ]);
    expect(components[1]?.description).toBe("Part of Signal\n\nA brief glow.");
    expect(components[2]?.description).toContain("incomplete");
    expect(JSON.stringify(components)).not.toMatch(/PRIVATE_NOTE|Later lamp|:unpublished/);
  });

  it("retains a legacy item supply when the original copy predates full membership paths", () => {
    const firefly: MonsterSlot = { primitiveId: 1, name: "Light", category: "DOMAIN", isMirrored: false,
      isMirrorable: false, hardModifiers: [], mirrorVector: null, originHeritageId: null,
      originCapabilityId: null, originEffectId: null, originItemId: "lamp", buCost: 2, quantity: 1,
      dependencyKey: "legacy", item: true, supplyNames: { "item:lamp": "Saved lantern" } };
    const saved: PinnedDefinition = { ...definition,
      references: [{ kind: "ITEM", id: "lamp", versionId: null, quantity: 1, isMirrored: false }] };
    const value = createCharacterPdfCompanion(copy, saved, [firefly], {});
    expect(value.components[0]?.name).toBe("Saved lantern");
    expect(value.rules[0]?.source).toBe("Saved lantern");
  });

  it("loads shared pinned rules once and retains each copy's separate state and attachment order", async () => {
    mocks.list.mockResolvedValue([{ copy, overrides: { currentVitality: 3, "consequence:leg": consequence } },
      { copy: { ...copy, id: "second", name: "Stone", currentVitality: 8 }, overrides: null }]);
    mocks.definition.mockResolvedValue({ ...definition, componentPins: [], imageUrl: "/art/monsters/scout.webp",
      portraitFrame: { x: 37, y: 49, zoom: 1.4 } });
    mocks.composition.mockResolvedValue([]);
    const values = await loadCharacterPdfCompanions("character", "clerk-owner");
    expect(mocks.list).toHaveBeenCalledWith("character", "clerk-owner");
    expect(mocks.definition).toHaveBeenCalledTimes(1);
    expect(mocks.composition).toHaveBeenCalledWith(expect.objectContaining({ name: "Scout" }), "clerk-owner", undefined,
      { trustedPinnedComposition: true });
    expect(values.map(value => [value.name, value.vitality.current, value.consequences.length])).toEqual([
      ["Fern", 3, 1], ["Stone", 8, 0],
    ]);
    for (const value of values) expect(value).toMatchObject({ portraitKey: "pinned-scout", portraitUrl: "/art/monsters/scout.webp",
      portraitFrame: { x: 37, y: 49, zoom: 1.4 } });
  });
});
