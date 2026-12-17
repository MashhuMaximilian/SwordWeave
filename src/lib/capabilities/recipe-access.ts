import { eligibleDie, type RuleInput } from "@/lib/engine/attack-output";

/**
 * An old OUTPUT role can also hold a rider or a printed exception.
 * Keep those pieces in the recipe when the user changes its die.
 * The stored role, version and mirror stay untouched on existing entries.
 */
export function recipeRole(slot: {
  primitive: RuleInput;
  role: string;
  isMirrored?: boolean | undefined;
}): string {
  const { primitive, role } = slot;
  if (primitive.category === "INTENSITY_DICE" || primitive.category === "OUTPUT" || role === "OUTPUT") {
    return !slot.isMirrored && eligibleDie(primitive) ? "OUTPUT" : "OTHER";
  }
  if (primitive.category === "VERB_TIER") return "VERB";
  if (primitive.category === "RANGE" || primitive.category === "DOMAIN") return primitive.category;
  return role;
}
