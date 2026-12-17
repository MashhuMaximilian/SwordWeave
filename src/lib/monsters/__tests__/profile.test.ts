import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BestiaryOperatingDetails } from "@/components/monsters/bestiary-operating-details";
import { BestiaryProfileEditor } from "@/components/monsters/bestiary-profile-editor";
import { BestiaryFilterFields } from "@/components/monsters/bestiary-filter-fields";
import { monsterDefinitionSchema, pinMonsterSnapshot } from "../model";
import {
  bestiaryFilterParams, bestiaryProfileSchema, bestiarySummary, isIndependentActor,
  operationNotes, type BestiaryProfile,
} from "../profile";
import { resolveMonster } from "../resolve";

const build = { name: "The Reed Bell", budget: 100, attributes: { physical: 5, mental: 1, magical: 0 } };
const skiff: BestiaryProfile = {
  nature: "VEHICLE", roles: ["MOUNT", "COMPANION"], operation: "MIXED",
  autonomy: "The **fog bell** sounds when mist rises.", requirements: "One pilot at the tiller.",
  resolution: "The pilot rolls with their own PB.", movement: "Canal travel.",
  crew: 1, passengers: 3, load: 12, damage: "The hull loses Vitality.",
  occupants: "A rider could fall overboard.", loss: "A jammed rudder prevents steering.",
  repair: "Return to a dock.",
};

describe("Bestiary identity and operation", () => {
  it("preserves old builds, personal statistics and pinned identities", () => {
    const old = monsterDefinitionSchema.parse(build);
    const current = monsterDefinitionSchema.parse({ ...build, profile: skiff });
    expect(old).not.toHaveProperty("profile");
    expect(isIndependentActor(old.profile)).toBe(true);
    expect(bestiarySummary(old.profile)).toBe("Creature · Monster · Independent");
    const baseline = resolveMonster(old, [], 7);
    expect(resolveMonster(current, [], 7)).toEqual({
      ...baseline, resolved: { ...baseline.resolved, computedAt: expect.any(String) },
    });
    const copy = pinMonsterSnapshot(current);
    current.profile!.roles.push("NPC");
    expect(copy.profile).toEqual(skiff);
    expect(copy).not.toHaveProperty("owner");
  });

  it("separates overlapping roles from actions, rejecting unspecified autonomy", () => {
    const crewed = { ...skiff, operation: "CREWED" as const };
    expect(isIndependentActor(crewed)).toBe(false);
    expect(operationNotes(crewed).join(" ")).not.toContain("fog bell");
    expect(isIndependentActor(skiff)).toBe(true);
    for (const profile of [
      { ...skiff, autonomy: " " }, { ...skiff, operation: "INDEPENDENT", autonomy: "" },
      { ...skiff, nature: "CONSTRUCT", autonomy: "" },
      { ...skiff, roles: ["NPC", "NPC"] }, { ...skiff, load: -1 },
      { ...skiff, owner: "not a rule" }, { ...skiff, passengers: 0.5 },
    ]) expect(bestiaryProfileSchema.safeParse(profile).success).toBe(false);
    expect(isIndependentActor({ ...skiff, autonomy: "" })).toBe(false);
    const creature = bestiaryProfileSchema.parse({ nature: "CREATURE", roles: ["MONSTER", "NPC", "MOUNT", "COMPANION"], operation: "INDEPENDENT" });
    expect(bestiarySummary(creature)).toContain("Monster, NPC, Mount, Companion");
  });

  it("renders named functions, capacity, Markdown notes and editable identity filters", () => {
    const preview = renderToStaticMarkup(createElement(BestiaryOperatingDetails, { profile: skiff }));
    for (const visible of ["Vehicle · Mount, Companion · Mixed", "Crew 1 · Passengers 3 · Cargo 12 Load",
      "fog bell", "One pilot", "own PB", "Canal travel", "hull", "overboard", "jammed rudder", "dock"]) {
      expect(preview).toContain(visible);
    }
    expect(preview).not.toContain("**fog bell**");
    const edit = renderToStaticMarkup(createElement(BestiaryProfileEditor, { profile: skiff, disabled: false, onChange: () => undefined }));
    expect(edit).toContain("Autonomous functions (required)");
    expect(edit).toContain("Passenger capacity");
    expect(edit).toContain("Text formatting");
    const filters = bestiaryFilterParams({ bestiaryNature: "CONSTRUCT", bestiaryRole: "NPC", bestiaryOperation: "" });
    expect(filters).toEqual({ bestiaryNature: "CONSTRUCT", bestiaryRole: "NPC" });
    const fields = renderToStaticMarkup(createElement(BestiaryFilterFields, { values: filters, onChange: () => undefined }));
    expect(fields).toContain("Vehicle");
    expect(fields).toContain("Mixed");
    expect(fields).toContain("Companion");
  });
});
