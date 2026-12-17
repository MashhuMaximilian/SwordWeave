import { describe, it, expect } from "vitest";
import {
  aggregateCharacterSheet,
  type CharacterSheetInput,
} from "../sheet";

function baseInput(overrides: Partial<CharacterSheetInput> = {}): CharacterSheetInput {
  return {
    level: 1,
    attrPhysical: 3,
    attrMental: 4,
    attrMagical: 3,
    attrProficient: "PHYSICAL",
    practiceSlices: {},
    startingBu: 25,
    buSpent: 10,
    dmBonusBu: 0,
    currentVitality: 12,
    size: "MEDIUM",
    primitiveLinks: [],
    capabilityLinks: [],
    itemLinks: [],
    ...overrides,
  };
}

describe("aggregateCharacterSheet", () => {
  it("supplies all three attack totals only when requested by the print projection", () => {
    expect(aggregateCharacterSheet(baseInput())).not.toHaveProperty("attackBonuses");
    expect(aggregateCharacterSheet(baseInput({ includeAttackBonuses: true })).attackBonuses)
      .toEqual({ physical: 5, mental: 6, magical: 5 });
  });

  it("produces 10 practices (3 phys + 4 mental + 3 magical)", () => {
    const sheet = aggregateCharacterSheet(baseInput());
    expect(sheet.practices).toHaveLength(10);
    expect(sheet.practiceAttributeMap.PHYSICAL).toHaveLength(3);
    expect(sheet.practiceAttributeMap.MENTAL).toHaveLength(4);
    expect(sheet.practiceAttributeMap.MAGICAL).toHaveLength(3);
  });

  it("computes BU balance with progression pool = 25 at L1", () => {
    const sheet = aggregateCharacterSheet(baseInput());
    expect(sheet.buBalance.progressionPool).toBe(25);
    expect(sheet.buBalance.progressionSpent).toBe(10);
    expect(sheet.buBalance.progressionRemaining).toBe(15);
  });

  it("computes vitality max at L1 = (10+PB) * 1", () => {
    const sheet = aggregateCharacterSheet(baseInput({ level: 1 }));
    // PB at L1 = 2
    expect(sheet.vitality.max).toBe((10 + 2) * 1);
    expect(sheet.vitality.current).toBe(12);
    expect(sheet.vitality.percent).toBe(100);
  });

  it("uses modified PB and Vitality contributions on the sheet", () => {
    const sheet = aggregateCharacterSheet(baseInput({
      level: 5,
      currentVitality: null,
      runtimeConditions: [{
        title: "Blessed resilience",
        active: true,
        modifiers: [
          { kind: "modify", target: "proficiency_bonus", operation: "add", value: 2 },
          { kind: "modify", target: "max_vitality", operation: "subtract", value: 3 },
        ],
      }],
    }));
    expect(sheet.vitality.max).toBe((10 + 5) * 5 - 3);
  });

  it("computes one DC from the proficient attribute", () => {
    const sheet = aggregateCharacterSheet(baseInput());
    expect(sheet.dc).toBe(5 + 3 + 2);
  });

  it("uses a saved primitive's mirror vector in build-review sheet totals", () => {
    const link: CharacterSheetInput["primitiveLinks"][number] = {
      primitiveId: 23152, source: "PERSONAL", acquiredAtLevel: 1, isMirrored: false,
      primitive: {
        id: 23152, name: "Attribute Increment +2 Physical", category: "SHEET_AUGMENT",
        buCost: 16, isMirrorable: true, mirrorBuCredit: 16, mirrorVector: "VARIABLE_VECTOR",
        hardModifiers: [{ kind: "modify", target: "attribute", operation: "add", value: { kind: "number", value: 2 },
          stacking: "stack", metadata: { recipient: "SELF", targetScope: { layer: "ATTRIBUTE", values: ["PHYSICAL"] } } }],
      },
    };
    const normal = aggregateCharacterSheet(baseInput({ primitiveLinks: [link] }));
    const mirrored = aggregateCharacterSheet(baseInput({ primitiveLinks: [{ ...link, isMirrored: true }] }));
    expect(normal.attributes.physical).toBe(5);
    expect(normal.dc).toBe(12);
    expect(mirrored.attributes.physical).toBe(1);
    expect(mirrored.dc).toBe(8);
  });

  it("shows a scoped saving throw fork in the sheet without changing the one DC", () => {
    const link: CharacterSheetInput["primitiveLinks"][number] = {
      primitiveId: 23219, source: "PERSONAL", acquiredAtLevel: 1, isMirrored: false,
      primitive: {
        id: 23219, name: "Physical Saving Throw +2", category: "SHEET_AUGMENT",
        buCost: 6, isMirrorable: true, mirrorBuCredit: 6, mirrorVector: "VARIABLE_VECTOR",
        hardModifiers: [{ kind: "modify", target: "action_roll", operation: "add", value: { kind: "number", value: 2 },
          stacking: "stack", metadata: { recipient: "SELF", targetScope: { layer: "METRIC", values: ["PHYSICAL_SAVE"] } } }],
      },
    };
    const before = aggregateCharacterSheet(baseInput());
    const active = aggregateCharacterSheet(baseInput({ primitiveLinks: [link] }));
    const mirrored = aggregateCharacterSheet(baseInput({ primitiveLinks: [{ ...link, isMirrored: true }] }));
    const save = (sheet: typeof before) => sheet.savingThrows.find(row => row.attribute === "PHYSICAL")?.bonus;
    expect(save(active)).toBe(save(before)! + 2);
    expect(save(mirrored)).toBe(save(before)! - 2);
    for (const axis of ["MENTAL", "MAGICAL"] as const) {
      expect(active.savingThrows.find(row => row.attribute === axis)?.bonus).toBe(before.savingThrows.find(row => row.attribute === axis)?.bonus);
    }
    expect(active.dc).toBe(before.dc);
    expect(mirrored.dc).toBe(before.dc);
  });

  it("flags encumbrance when load exceeds capacity", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        itemLinks: [
          // 5 slots of MEDIUM items with loadValue=10 each → 50 load
          ...Array.from({ length: 5 }, (_, i) => ({
            itemId: `item-${i}`,
            equipped: true,
            item: {
              id: `item-${i}`,
              name: `Heavy Item ${i}`,
              itemType: "ARMOR" as const,
              rarity: "COMMON" as const,
              slotCost: 1,
              isTwoHanded: false,
              isConsumable: false,
              // Phase 8.4 v24.5: required by ItemLinkSnapshot.
              buCost: 0,
            },
          })),
        ],
      }),
    );
    expect(sheet.encumbrance.load).toBeGreaterThan(0);
    expect(sheet.equippedItemCount).toBe(5);
  });

  it("aggregates capabilities from links", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        capabilityLinks: [
          {
            capabilityId: "cap-1",
            acquiredAtLevel: 1,
            capability: {
              id: "cap-1",
              name: "Fire Strike",
              type: "ACTIVE",
              sourceType: "MAGICAL",
            },
          },
          {
            capabilityId: "cap-2",
            acquiredAtLevel: 1,
            capability: {
              id: "cap-2",
              name: "Toughness",
              type: "PASSIVE",
              sourceType: "PHYSICAL",
            },
          },
        ],
      }),
    );
    expect(sheet.capabilityCount).toBe(2);
  });

  it("applies hardModifier-based practice bonuses (not buCost proxy)", () => {
    // Phase 8.I i2 (Mashu 2026-08-04): practice bonuses now come from
    // hardModifiers targeting skill_practice_check, NOT from buCost.
    // The primitive has a real `add 4` modifier to MENTAL practice.
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 100,
            source: "PERSONAL",
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 100,
              name: "Sharp Mind",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 4, // No longer used as bonus source
              isMirrorable: false,
              mirrorBuCredit: 0,
              hardModifiers: [
                {
                  target: "skill_practice_check",
                  operation: "add",
                  value: 4,
                  metadata: {
                    targetScope: {
                      layer: "PRACTICE",
                      values: ["REASON"], // MENTAL practice
                    },
                  },
                },
              ],
            },
          },
        ],
      }),
    );
    // The MENTAL practice (reason) should pick up the +4 from
    // Sharp Mind's hardModifier.
    const reason = sheet.practices.find((p) => p.practice === "reason");
    expect(reason?.primitiveContributions).toHaveLength(1);
    expect(reason?.primitiveContributions[0]?.primitiveName).toBe("Sharp Mind");
    expect(reason?.primitiveContributions[0]?.bonus).toBe(4);
  });

  it("a CHARACTER_SHEET_AUGMENT primitive with NO skill_practice_check modifier contributes 0", () => {
    // The old buCost-proxy would have contributed +2 here. With i2,
    // a primitive with no hardModifier targeting skill_practice_check
    // contributes nothing — the buCost heuristic is gone.
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 101,
            source: "PERSONAL",
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 101,
              name: "Generic Sheet Augment",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 2,
              isMirrorable: false,
              mirrorBuCredit: 0,
              hardModifiers: [], // No practice modifier
            },
          },
        ],
      }),
    );
    // No practice should have a primitive bonus.
    const withBonus = sheet.practices.filter(
      (p) => p.primitiveContributions.length > 0,
    );
    expect(withBonus).toHaveLength(0);
  });

  it("L5 progression pool = max(25, cumulative(5)) = 69", () => {
    // Phase 8.1 batch 10g: cumulative(5) = 25 + 4*10 + 4 = 69.
    const sheet = aggregateCharacterSheet(baseInput({ level: 5, buSpent: 30 }));
    expect(sheet.buBalance.progressionPool).toBe(69);
    expect(sheet.buBalance.progressionRemaining).toBe(39);
  });

  it("handles null current vitality (sheet shows max only)", () => {
    const sheet = aggregateCharacterSheet(baseInput({ currentVitality: null }));
    expect(sheet.vitality.current).toBeNull();
    expect(sheet.vitality.percent).toBeNull();
  });

  it("clamps stored current vitality when derived max falls below it", () => {
    const sheet = aggregateCharacterSheet(baseInput({ currentVitality: 99 }));
    expect(sheet.vitality.max).toBe(12);
    expect(sheet.vitality.current).toBe(12);
    expect(sheet.vitality.percent).toBe(100);
  });

  it("computes PB contribution only on proficient practices", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({ level: 4, attrProficient: "MENTAL" }),
    );
    // At L4, PB = 2 + (4-1)/4 = 2 (PB increments every 4 levels, L1, L5, L9...)
    // Mental practices get PB; physical and magical do not
    const mentalPractice = sheet.practices.find((p) => p.practice === "reason");
    const physicalPractice = sheet.practices.find((p) => p.practice === "prowess");
    expect(mentalPractice?.pbContribution).toBe(2);
    expect(physicalPractice?.pbContribution).toBe(0);
  });
});
import type { ConditionContext } from "../condition-evaluator";

describe("aggregateCharacterSheet — i2.6 condition filter", () => {
  function makeInputWithCondition(
    condition: unknown,
    overrides: Partial<CharacterSheetInput> = {},
  ): CharacterSheetInput {
    return baseInput({
      ...overrides,
      primitiveLinks: [
        {
          primitiveId: 11848,
          source: "PERSONAL",
          acquiredAtLevel: 1,
          isMirrored: false,
          primitive: {
            id: 11848,
            name: "Broad Familiarity (fork)",
            category: "SHEET_AUGMENT",
            buCost: 5,
            isMirrorable: false,
            mirrorBuCredit: 0,
            hardModifiers: [
              {
                kind: "modify",
                value: 1, // half PB simplified to +1 for the MVP
                target: "skill_practice_check",
                operation: "add",
                metadata: {
                  targetScope: {
                    layer: "PRACTICE",
                    values: ["FIELDCRAFT"],
                  },
                },
                condition,
              } as unknown,
            ],
          },
        },
      ],
    });
  }

  const conditionContext = (
    overrides: {
      proficient?: "prowess" | "fieldcraft" | null;
      vitality?: number;
      vitalityMax?: number;
      flags?: string[];
    } = {},
  ): ConditionContext => ({
    character: {
      vitality: overrides.vitality ?? 30,
      vitalityMax: overrides.vitalityMax ?? 60,
      saveDc: 14,
      blockValue: 6,
      attributes: { physical: 5, mental: 2, magical: 3 },
      practices: {
        prowess: 5, finesse: 4, fieldcraft: 5, awareness: 4, reason: 3,
        knowledge: 4, influence: 3, mysticism: 4, communion: 3, intuition: 5,
      },
      proficiencies: new Set(
        overrides.proficient === "prowess" ? ["prowess"] :
        overrides.proficient === "fieldcraft" ? ["fieldcraft"] :
        []
      ),
      flags: new Set(overrides.flags ?? []),
      custom: {},
    },
  });

  it("no conditionContext provided → all modifiers fire (legacy default)", () => {
    // Practice 'fieldcraft' should receive +1 from Broad Familiarity.
    const sheet = aggregateCharacterSheet(
      makeInputWithCondition(null) // null condition
    );
    const fc = sheet.practices.find(p => p.practice === "fieldcraft");
    expect(fc).toBeDefined();
    // The primitive contributes its bonus regardless of proficiency
    // (no conditionContext = pre-i2.6 default behavior).
    const bfContribution = fc!.primitiveContributions.find(
      c => c.primitiveName === "Broad Familiarity (fork)"
    );
    expect(bfContribution?.bonus).toBe(1);
  });

  it("actor:not_proficient applies to ALL non-proficient practices, none for proficient", () => {
    // Proficient in prowess only. The fixture covers all 10 practices
    // so we can verify the bonus lands on all 9 non-proficient ones
    // and skips the proficient one.
    const ctx = conditionContext({ proficient: "prowess" });
    const ALL_TEN = [
      "PROWESS", "FIELDCRAFT", "REASON", "INFLUENCE", "COMMUNION",
      "INTUITION", "MYSTICISM", "KNOWLEDGE", "AWARENESS", "FINESSE",
    ];
    const input: CharacterSheetInput = {
      ...baseInput({
        primitiveLinks: [{
          primitiveId: 11848, source: "PERSONAL", acquiredAtLevel: 1,
          isMirrored: false,
          primitive: {
            id: 11848, name: "Broad Familiarity (fork)",
            category: "SHEET_AUGMENT", buCost: 5, isMirrorable: false,
            mirrorBuCredit: 0,
            hardModifiers: [{
              kind: "modify", value: 1, target: "skill_practice_check",
              operation: "add",
              metadata: {
                targetScope: { layer: "PRACTICE", values: ALL_TEN },
              },
              condition: { kind: "tags", customTags: ["actor:not_proficient"] },
            }],
          },
        }],
      }),
      conditionContext: ctx,
    };
    const result = aggregateCharacterSheet(input);
    const allP = ["prowess", "finesse", "fieldcraft", "awareness", "reason",
      "knowledge", "influence", "mysticism", "communion", "intuition"];
    for (const p of allP) {
      const pr = result.practices.find(x => x.practice === p)!;
      const bf = pr.primitiveContributions.find(
        c => c.primitiveName === "Broad Familiarity (fork)"
      );
      if (p === "prowess") {
        expect(bf).toBeUndefined();  // proficient → does NOT fire
      } else {
        expect(bf?.bonus).toBe(1);    // not proficient → fires
      }
    }
  });

  it("actor:not_proficient (dynamic via currentPractice) fires for non-proficient → bonus applies", () => {
    // Character is proficient in prowess, NOT fieldcraft.
    // Condition: "actor:not_proficient" → engine reads
    // currentPractice from the per-practice walk and checks
    // against proficiencies. Fieldcraft fires.
    const ctx = conditionContext({ proficient: "prowess" });
    const input: CharacterSheetInput = {
      ...makeInputWithCondition(
        { kind: "tags", customTags: ["actor:not_proficient"] }
      ),
      conditionContext: ctx,
    };
    const result = aggregateCharacterSheet(input);
    const fc = result.practices.find(p => p.practice === "fieldcraft");
    const bf = fc!.primitiveContributions.find(
      c => c.primitiveName === "Broad Familiarity (fork)"
    );
    expect(bf?.bonus).toBe(1);
  });

  it("actor:not_proficient does NOT fire when proficient → no bonus", () => {
    // Character is proficient in fieldcraft — the bonus does not
    // apply to fieldcraft checks (only to non-proficient ones).
    const ctx = conditionContext({ proficient: "fieldcraft" });
    const input: CharacterSheetInput = {
      ...makeInputWithCondition(
        { kind: "tags", customTags: ["actor:not_proficient"] }
      ),
      conditionContext: ctx,
    };
    const result = aggregateCharacterSheet(input);
    const fc = result.practices.find(p => p.practice === "fieldcraft");
    const bf = fc!.primitiveContributions.find(
      c => c.primitiveName === "Broad Familiarity (fork)"
    );
    // Condition fails when proficient → Broad Familiarity contributes 0
    expect(bf).toBeUndefined();
  });

  it("narrative condition always fires (GM-triggered hint)", () => {
    const ctx = conditionContext({ proficient: "fieldcraft" }); // even if proficient
    const input: CharacterSheetInput = {
      ...makeInputWithCondition(
        { kind: "narrative", text: "when tracking enemies" }
      ),
      conditionContext: ctx,
    };
    const result = aggregateCharacterSheet(input);
    const fc = result.practices.find(p => p.practice === "fieldcraft");
    const bf = fc!.primitiveContributions.find(
      c => c.primitiveName === "Broad Familiarity (fork)"
    );
    expect(bf?.bonus).toBe(1); // narrative always passes
  });
});


// ---- Phase 8.I i2 finish — primitive walks for attribute + DC ----

describe("aggregateCharacterSheet — i2 finish (attribute + DC walks)", () => {
  it("attribute: +1 to physical primitive adds 1 to displayed physical", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrPhysical: 3,
        primitiveLinks: [
          {
            primitiveId: 1,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 1,
              name: "Boost Physical",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "attribute.physical",
                  operation: "add",
                  value: 1,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.attributes.physical).toBe(4); // 3 + 1
  });

  it("displays a conditional bound attribute increment only while its condition is met", () => {
    const primitiveLinks: CharacterSheetInput["primitiveLinks"] = [{
      primitiveId: 22492, source: "PERSONAL", acquiredAtLevel: 1, isMirrored: false,
      primitive: {
        id: 22492, name: "Conditional Physical", category: "SHEET_AUGMENT",
        buCost: 4, isMirrorable: true, mirrorBuCredit: 4,
        hardModifiers: [{
          kind: "modify", target: "attribute", operation: "add", value: { kind: "number", value: 1 },
          metadata: { targetScope: { layer: "ATTRIBUTE", values: ["PHYSICAL"] } },
          condition: { kind: "compound", tokens: ["self:stat|vitality|<|10"] },
        }],
      },
    }];
    const context = (vitality: number): ConditionContext => ({
      character: {
        vitality, vitalityMax: 20, saveDc: 10, blockValue: 0,
        attributes: { physical: 3, mental: 4, magical: 3 },
        practices: {} as ConditionContext["character"]["practices"],
        proficiencies: new Set(["physical"]), flags: new Set(), custom: {},
      },
    });
    expect(aggregateCharacterSheet(baseInput({ primitiveLinks, conditionContext: context(20) })).attributes.physical).toBe(3);
    expect(aggregateCharacterSheet(baseInput({ primitiveLinks, conditionContext: context(5) })).attributes.physical).toBe(4);
  });

  it("displays rounded half-PB familiarity only on non-proficient Practices", () => {
    const primitiveLinks: CharacterSheetInput["primitiveLinks"] = [{
      primitiveId: 22393, source: "PERSONAL", acquiredAtLevel: 1, isMirrored: false,
      primitive: {
        id: 22393, name: "Broad Familiarity", category: "PRACTICE_PROGRESSION_AUGMENT",
        buCost: 8, isMirrorable: true, mirrorBuCredit: 8,
        hardModifiers: [{
          kind: "modify", target: "skill_practice_check", operation: "add",
          value: { kind: "derived", which: "pb_half" },
          metadata: { targetScope: { layer: "PRACTICE", values: ["PROWESS", "AWARENESS"] } },
          condition: { kind: "tags", customTags: ["actor:not_proficient"] },
        }],
      },
    }];
    const conditionContext: ConditionContext = {
      character: {
        vitality: 20, vitalityMax: 20, saveDc: 13, blockValue: 0,
        attributes: { physical: 3, mental: 4, magical: 3 },
        practices: {} as ConditionContext["character"]["practices"],
        proficiencies: new Set(["physical", "prowess"]), flags: new Set(), custom: {},
      },
    };
    const sheet = aggregateCharacterSheet(baseInput({ level: 5, primitiveLinks, conditionContext }));
    const bonus = (practice: string) => sheet.practices.find((entry) => entry.practice === practice)
      ?.primitiveContributions.find((entry) => entry.primitiveName === "Broad Familiarity")?.bonus ?? 0;
    expect(bonus("prowess")).toBe(0);
    expect(bonus("awareness")).toBe(2);
  });

  it("attribute: +2 to mental primitive adds 2 to displayed mental", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrMental: 4,
        primitiveLinks: [
          {
            primitiveId: 2,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 2,
              name: "Boost Mental",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "attribute.mental",
                  operation: "add",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.attributes.mental).toBe(6); // 4 + 2
  });

  it("attribute: subtract op subtracts from displayed attribute", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrPhysical: 5,
        primitiveLinks: [
          {
            primitiveId: 3,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 3,
              name: "Cripple Physical",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "attribute.physical",
                  operation: "subtract",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.attributes.physical).toBe(3); // 5 - 2
  });

  it("attribute: mirrored primitive inverts sign", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrPhysical: 3,
        primitiveLinks: [
          {
            primitiveId: 4,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: true,
            primitive: {
              id: 4,
              name: "Boost Physical (mirrored)",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "attribute.physical",
                  operation: "add",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.attributes.physical).toBe(1); // 3 - 2 (mirrored)
  });

  it("defense_dc: +1 to physical DC primitive adds to base DC", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrPhysical: 3,
        primitiveLinks: [
          {
            primitiveId: 1,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 5,
              name: "Boost Save DC",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "defense_dc.physical",
                  operation: "add",
                  value: 1,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.dc).toBe(11);
  });

  it("legacy mental defense grants the single DC even when Physical is chosen", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrProficient: "PHYSICAL",
        attrMental: 4,
        primitiveLinks: [
          {
            primitiveId: 6,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 6,
              name: "Mental DC +2",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "defense_dc.mental",
                  operation: "add",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    // The legacy target is global; base uses chosen Physical (3).
    expect(sheet.dc).toBe(12);
  });
});


describe("aggregateCharacterSheet — saving throws + save DC (R3-Q1 split)", () => {
  it("savingThrow PHYSICAL = physical + PB (proficient)", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({ attrPhysical: 3, attrProficient: "PHYSICAL" }),
    );
    const st = sheet.savingThrows.find((s) => s.attribute === "PHYSICAL");
    // 3 + 2 (PB) = 5
    expect(st?.bonus).toBe(5);
  });

  it("savingThrow MENTAL = mental only (not proficient)", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({ attrMental: 4, attrProficient: "PHYSICAL" }),
    );
    const st = sheet.savingThrows.find((s) => s.attribute === "MENTAL");
    // 4 + 0 = 4
    expect(st?.bonus).toBe(4);
  });

  it("DC = 5 + chosen Physical + PB", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({ attrPhysical: 3, attrProficient: "PHYSICAL" }),
    );
    expect(sheet.dc).toBe(10);
  });

  it("Mental saving throw does not create another DC", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({ attrMental: 4, attrProficient: "PHYSICAL" }),
    );
    expect(sheet.dc).toBe(10);
    expect(sheet.savingThrows.find((s) => s.attribute === "MENTAL")?.bonus).toBe(4);
  });

  it("savingThrow primitive modifier adds to ST", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrPhysical: 3,
        attrProficient: "PHYSICAL",
        primitiveLinks: [
          {
            primitiveId: 10,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 10,
              name: "Boost Save Prowess",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "saving_throw.physical",
                  operation: "add",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    const st = sheet.savingThrows.find((s) => s.attribute === "PHYSICAL");
    // (3 + 2 PB) + 2 primitive = 7
    expect(st?.bonus).toBe(7);
  });

  it("saveDC primitive modifier adds to DC", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrPhysical: 3,
        attrProficient: "PHYSICAL",
        primitiveLinks: [
          {
            primitiveId: 11,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 11,
              name: "Boost DC Prowess",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "save_dc.physical",
                  operation: "add",
                  value: 1,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.dc).toBe(11);
  });
});


describe("aggregateCharacterSheet - Wave 2 (speed + carry)", () => {
  it("speed: walking default = 30 (no primitives)", () => {
    const sheet = aggregateCharacterSheet(baseInput());
    expect(sheet.speedByType["WALKING_SPEED"]).toBe(30);
  });

  it("speed: +10 walking primitive adds to walking speed", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 20,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 20,
              name: "+10 Walking",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "speed.walking",
                  operation: "add",
                  value: 10,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.speedByType["WALKING_SPEED"]).toBe(40);
  });

  it("floors a mirrored movement penalty at zero without changing other speeds", () => {
    const sheet = aggregateCharacterSheet(baseInput({
      primitiveLinks: [{
        primitiveId: 23001,
        source: "PERSONAL" as const,
        acquiredAtLevel: 1,
        isMirrored: true,
        primitive: {
          id: 23001,
          name: "Climbing Speed +20",
          category: "MOBILITY_LOCOMOTION",
          buCost: 9,
          isMirrorable: true,
          mirrorBuCredit: 9,
          hardModifiers: [{ target: "speed", operation: "add", value: { kind: "number", value: 20 }, metadata: { targetScope: { layer: "METRIC", values: ["CLIMBING_SPEED"] } } }],
        },
      }],
    }));
    expect(sheet.speedByType["CLIMBING_SPEED"]).toBe(0);
    expect(sheet.speedByType["WALKING_SPEED"]).toBe(30);
  });

  it("carry_capacity: MEDIUM default = 40 + physical*5", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({ size: "MEDIUM", attrPhysical: 3 }),
    );
    // 40 + 3*5 = 55
    expect(sheet.carryCapacity).toBe(55);
  });

  it("carry_capacity: +20 primitive adds to base capacity", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        size: "MEDIUM",
        attrPhysical: 3,
        primitiveLinks: [
          {
            primitiveId: 21,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 21,
              name: "Backpack",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "carry_capacity",
                  operation: "add",
                  value: 20,
                },
              ],
            },
          },
        ],
      }),
    );
    // (40 + 3*5) + 20 = 75
    expect(sheet.carryCapacity).toBe(75);
  });

  it("uses capacity forks and current Physical for encumbrance as well as the displayed limit", () => {
    const itemLinks: CharacterSheetInput["itemLinks"] = [{
      itemId: "load-stack", equipped: false, quantity: 60,
      item: { id: "load-stack", name: "Supply tokens", itemType: "GEAR", rarity: "COMMON",
        slotCost: 0, isTwoHanded: false, isConsumable: false, buCost: 0, size: "SMALL" },
    }];
    const capacity: CharacterSheetInput["primitiveLinks"][number] = {
      primitiveId: 23175, source: "PERSONAL", acquiredAtLevel: 1, isMirrored: false,
      primitive: { id: 23175, name: "Carry Capacity Augment +20", category: "SHEET_AUGMENT",
        buCost: 4, isMirrorable: true, mirrorBuCredit: 4, mirrorVector: "VARIABLE_VECTOR",
        hardModifiers: [{ kind: "modify", target: "carry_capacity", operation: "add", value: { kind: "number", value: 20 } }] },
    };
    const physical: CharacterSheetInput["primitiveLinks"][number] = {
      primitiveId: 23152, source: "PERSONAL", acquiredAtLevel: 1, isMirrored: false,
      primitive: { id: 23152, name: "Attribute Increment +2 Physical", category: "SHEET_AUGMENT",
        buCost: 16, isMirrorable: true, mirrorBuCredit: 16, mirrorVector: "VARIABLE_VECTOR",
        hardModifiers: [{ kind: "modify", target: "attribute", operation: "add", value: { kind: "number", value: 2 },
          metadata: { targetScope: { layer: "ATTRIBUTE", values: ["PHYSICAL"] } } }] },
    };
    const baseline = aggregateCharacterSheet(baseInput({ itemLinks }));
    const augmented = aggregateCharacterSheet(baseInput({ itemLinks, primitiveLinks: [capacity, physical] }));
    const mirrored = aggregateCharacterSheet(baseInput({ itemLinks, primitiveLinks: [{ ...capacity, isMirrored: true }] }));
    expect(baseline.encumbrance).toMatchObject({ capacity: 55, load: 60, encumbered: true });
    expect(augmented.carryCapacity).toBe(85);
    expect(augmented.encumbrance).toMatchObject({ capacity: 85, load: 60, encumbered: false });
    expect(mirrored.encumbrance).toMatchObject({ capacity: 35, load: 60, encumbered: true });
  });

  it("load: item-derived + primitive load contributions", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        itemLinks: [
          ...Array.from({ length: 3 }, (_, i) => ({
            itemId: `item-${i}`,
            equipped: true,
            item: {
              id: `item-${i}`,
              name: `Medium Item ${i}`,
              itemType: "ARMOR" as const,
              rarity: "COMMON" as const,
              slotCost: 1,
              isTwoHanded: false,
              isConsumable: false,
              buCost: 0,
              size: "MEDIUM" as const,
            },
          })),
        ],
        primitiveLinks: [
          {
            primitiveId: 22,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 22,
              name: "Lighten",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "load",
                  operation: "subtract",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    // 3 MEDIUM items @ 2 Load each = 6; -2 primitive = 4
    expect(sheet.load).toBe(4);
  });

  it("equip_slot increases available slots without counting as an equipped item", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        itemLinks: [
          {
            itemId: "item-1",
            equipped: true,
            item: {
              id: "item-1",
              name: "Heavy Item",
              itemType: "ARMOR" as const,
              rarity: "COMMON" as const,
              slotCost: 1,
              isTwoHanded: false,
              isConsumable: false,
              buCost: 0,
              size: "MEDIUM" as const,
            },
          },
        ],
        primitiveLinks: [
          {
            primitiveId: 23,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 23,
              name: "Extra Slot",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "equip_slot",
                  operation: "add",
                  value: 1,
                },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.equipSlotsUsed).toBe(1);
    expect(sheet.encumbrance.equipSlotsUsed).toBe(1);
    expect(sheet.encumbrance.equipSlotsAvailable).toBe(7);
  });
});


describe("aggregateCharacterSheet - Wave 5 (size, source_type, complexity, combat_action)", () => {
  it("size: defaults to MEDIUM when no primitives", () => {
    const sheet = aggregateCharacterSheet(baseInput());
    expect(sheet.resolvedSize).toBe("MEDIUM");
  });

  it("size: +1 LARGE primitive sets resolvedSize to LARGE", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 40,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 40,
              name: "Enlarge",
              category: "MORPHOLOGICAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "size.large", operation: "set", value: 1 },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.resolvedSize).toBe("LARGE");
  });

  it("source_type: set primitive overrides default", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        attrProficient: "PHYSICAL",
        primitiveLinks: [
          {
            primitiveId: 41,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 41,
              name: "Force Source",
              category: "MAGICAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "source_type.magical", operation: "set", value: 1 },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.resolvedSourceType).toBe("MAGICAL");
  });

  it("complexity: sums numeric primitive contributions", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 42,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 42,
              name: "Complex Cap",
              category: "CHARACTER_SHEET_AUGMENT",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "complexity", operation: "add", value: 3 },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.complexity).toBe(3);
  });

  it("combat_action: grant primitive sets inCombat=true", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 43,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 43,
              name: "Initiative",
              category: "TACTICAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "combat_action", operation: "grant", value: 1 },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.inCombat).toBe(true);
  });

  it("upkeep_cost: sums numeric primitive contributions", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 44,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 44,
              name: "Maint Cost",
              category: "CAPABILITY_MAINTENANCE",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "upkeep_cost", operation: "add", value: 2 },
              ],
            },
          },
        ],
      }),
    );
    expect(sheet.upkeepCost).toBe(2);
  });
});


describe("aggregateCharacterSheet - Wave 6 (behavior variables)", () => {
  it("legendary_resistance: add 1 primitive grants 1 charge", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 50,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 50,
              name: "Legendary Resistance",
              category: "EXISTENTIAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "behavior.legendary_resistance",
                  operation: "add",
                  value: 1,
                },
              ],
            },
          },
        ],
      }),
    );
    const lr = sheet.behaviorVariables.find(
      (b) => b.key === "legendary_resistance",
    );
    expect(lr).toBeDefined();
    expect(lr?.value).toBe(1);
  });

  it("action_points: subtract 1 primitive consumes a charge", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 51,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 51,
              name: "Action Point",
              category: "EXISTENTIAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "behavior.action_points", operation: "add", value: 4 },
              ],
            },
          },
          {
            primitiveId: 52,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 52,
              name: "Spent Action",
              category: "EXISTENTIAL",
              buCost: 0,
              isMirrorable: false,
              mirrorBuCredit: 0,
              hardModifiers: [
                { target: "behavior.action_points", operation: "subtract", value: 1 },
              ],
            },
          },
        ],
      }),
    );
    const ap = sheet.behaviorVariables.find(
      (b) => b.key === "action_points",
    );
    expect(ap).toBeDefined();
    expect(ap?.value).toBe(3); // 4 - 1
  });

  it("mirrored primitive inverts behavior variable sign", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 53,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: true,
            primitive: {
              id: 53,
              name: "Mirrored LR",
              category: "EXISTENTIAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                {
                  target: "behavior.legendary_resistance",
                  operation: "add",
                  value: 2,
                },
              ],
            },
          },
        ],
      }),
    );
    const lr = sheet.behaviorVariables.find(
      (b) => b.key === "legendary_resistance",
    );
    // Mirrored: +2 -> -2. Variable is present with negative value.
    expect(lr).toBeDefined();
    expect(lr?.value).toBe(-2);
  });

  it("behavior variable omitted when sum is 0", () => {
    const sheet = aggregateCharacterSheet(
      baseInput({
        primitiveLinks: [
          {
            primitiveId: 54,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 54,
              name: "Add 1",
              category: "EXISTENTIAL",
              buCost: 1,
              isMirrorable: true,
              mirrorBuCredit: 1,
              hardModifiers: [
                { target: "behavior.x", operation: "add", value: 1 },
              ],
            },
          },
          {
            primitiveId: 55,
            source: "PERSONAL" as const,
            acquiredAtLevel: 1,
            isMirrored: false,
            primitive: {
              id: 55,
              name: "Subtract 1",
              category: "EXISTENTIAL",
              buCost: 0,
              isMirrorable: false,
              mirrorBuCredit: 0,
              hardModifiers: [
                { target: "behavior.x", operation: "subtract", value: 1 },
              ],
            },
          },
        ],
      }),
    );
    const x = sheet.behaviorVariables.find((b) => b.key === "x");
    expect(x).toBeUndefined();
  });
});
