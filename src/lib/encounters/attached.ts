import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { characterMonsterCompanions, monsterCopies, monsterVersions } from "@/db/schema";
import { requireCharacterCompanionOwner } from "@/lib/character/companions";
import { resolveMonsterComposition } from "@/lib/monsters/composition";
import { isIndependentActor } from "@/lib/monsters/profile";
import { monsterCost } from "@/lib/monsters/resolve";
import type { PinnedDefinition } from "@/lib/monsters/service";
import type { EncounterParticipant } from "./budget";

/** Call only for selected characters. A readable or editable character never
 * confers access to its owner's play copies. No overrides are needed for BU. */
export async function attachedParticipants(
  owner: string,
  characterId: string,
  character: { userId: string | null },
  ids?: string[],
) {
  await requireCharacterCompanionOwner(characterId, owner, character);
  const copies = await db.select({
    id: monsterCopies.id, name: monsterCopies.name, pin: monsterCopies.templateVersionId,
    definition: sql<PinnedDefinition | null>`case when ${monsterCopies.templateVersionId} is null
      then ${monsterCopies.definition} else ${monsterVersions.definition} end`,
  }).from(characterMonsterCompanions)
    .innerJoin(monsterCopies, eq(monsterCopies.id, characterMonsterCompanions.copyId))
    .leftJoin(monsterVersions, eq(monsterVersions.id, monsterCopies.templateVersionId))
    .where(and(
      eq(characterMonsterCompanions.characterId, characterId),
      eq(monsterCopies.userId, owner),
      ids ? inArray(monsterCopies.id, ids) : undefined,
    ))
    .orderBy(asc(characterMonsterCompanions.position), asc(characterMonsterCompanions.id));
  const participants: EncounterParticipant[] = [];
  const equipment = new Map<string, number>();
  for (const copy of copies) {
    const definition = copy.definition;
    if (!definition) continue;
    const key = copy.pin ?? copy.id;
    let itemBu = equipment.get(key);
    if (itemBu === undefined) {
      try {
        const slots = await resolveMonsterComposition(definition, owner, undefined, {
          trustedPinnedComposition: Boolean(copy.pin && Array.isArray(definition.componentPins)),
        });
        itemBu = monsterCost(slots).itemBu;
        equipment.set(key, itemBu);
      } catch {
        // A missing pin is not a zero-cost build. Let the GM use a manual row.
        continue;
      }
    }
    participants.push({
      id: copy.id, name: copy.name, characterId, side: "party",
      budget: definition.budget, itemBu, independent: isIndependentActor(definition.profile),
      role: definition.profile?.nature === "VEHICLE" ? "vehicle" : "companion",
    });
  }
  return { participants, unavailableCount: copies.length - participants.length };
}
