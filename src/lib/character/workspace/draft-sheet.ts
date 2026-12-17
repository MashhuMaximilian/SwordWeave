import { effectivePrimitiveLinks } from "./effective-primitives";
import { applyConditionOverrides, runtimeConditionModifiers } from "@/lib/character/condition-overrides";
import { activeRestrictions, occurrenceEnabled, type ConsequenceOccurrence } from "@/lib/character/consequences/types";
import { effectiveAvailability, instanceSupplyPaths } from "./model";
import { readWorkspace } from "./read";
import type { WorkspaceGraph } from "./model";
import type { WorkspaceDefinitionCache } from "./load-nodes";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { characters, characterConsequences } from "@/db/schema";
import { aggregateCharacterSheet, type CharacterSheetInput } from "@/lib/engine/sheet";

/** Uses the same materialized membership rows and two-pass condition evaluation
 * as the sheet page. It intentionally bypasses the live resolver cache. */
export async function readDraftSheet(
  characterId: string, currentGraph?: WorkspaceGraph, proposedVitality?: number,
  proposedConsequences?: readonly ConsequenceOccurrence[],
  proposedProgression?: Pick<CharacterSheetInput, "level" | "dmBonusBu">,
  definitions?: WorkspaceDefinitionCache,
  includeAttackBonuses = false,
) {
  const row = await db.query.characters.findFirst({
    where: eq(characters.id, characterId),
    with: {
      primitiveLinks: { with: { primitive: true } },
      capabilityLinks: { with: { capability: true } },
      itemLinks: { with: { item: true } },
    },
  });
  if (!row) throw new Error("Character not found.");
  const [graph, occurrences, pinnedLinks] = await Promise.all([
    currentGraph ?? readWorkspace(characterId),
    proposedConsequences ?? db.select().from(characterConsequences).where(eq(characterConsequences.characterId, characterId))
      .then(rows => rows.filter(condition => !condition.deletedAt).map(condition => condition.occurrence)),
    effectivePrimitiveLinks(row.primitiveLinks, definitions),
  ]);
  const restrictions = activeRestrictions(occurrences);
  const input: CharacterSheetInput = {
    ...row,
    ...proposedProgression,
    currentVitality: proposedVitality ?? row.currentVitality,
    practiceSlices: row.practiceSlices as CharacterSheetInput["practiceSlices"],
    primitiveLinks: pinnedLinks.map(link => {
      const primitive = link.primitive;
      return {
        ...link,
        primitive: { ...primitive, hardModifiers:
          primitive.consequenceBehavior || !effectiveAvailability(`primitive:${link.primitiveId}`, instanceSupplyPaths(graph, link), restrictions).available
            ? [] : applyConditionOverrides(primitive.hardModifiers ?? [], occurrences, "primitive", String(link.primitiveId)),
        },
      };
    }),
    capabilityLinks: row.capabilityLinks,
    itemLinks: row.itemLinks,
    runtimeConditions: occurrences.filter(condition => condition.source === "custom" && occurrenceEnabled(condition)).map(condition => ({
      title: condition.title, active: true, modifiers: runtimeConditionModifiers(condition),
    })),
  };
  const base = aggregateCharacterSheet(input);
  return aggregateCharacterSheet({ ...input, includeAttackBonuses, conditionContext: { character: {
    vitality: input.currentVitality ?? base.vitality.max,
    vitalityMax: base.vitality.max,
    saveDc: base.dc,
    blockValue: base.behaviorVariables.find(b => b.key === "blockvalue")?.value ?? 0,
    attributes: base.attributes,
    practices: Object.fromEntries(base.practices.map(p => [p.practice, p.total])) as never,
    proficiencies: new Set([
      ...base.practices.filter(p => p.training > 0).map(p => p.practice),
      ...(row.attrProficient ? [row.attrProficient.toLowerCase()] : []),
    ]),
    flags: new Set(), custom: {
      proficiency_bonus: base.proficiencyBonus,
      ...Object.fromEntries(base.savingThrows.map((save) => [
        `${save.attribute.toLowerCase()}_saving_throw`, save.bonus,
      ])),
    },
  } } });
}
