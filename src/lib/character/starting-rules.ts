const startingRules = [
  ["verbTier", "VERB_TIER", "Verb tier", ""],
  ["domain", "DOMAIN", "Domain", ""],
  ["range", "RANGE", "Range", "Touch"],
  ["dieType", "INTENSITY_DICE", "Die type", "1d4"],
] as const;

// Automatic foundations have no piece key. Authored and reused pieces keep
// their key, even when they came from a capability. A damage modifier can
// share the die category with the automatic d4 and still cost BU.
export function groupStartingRules<T extends Record<string, unknown>>(
  access: Record<string, unknown>,
  placements: readonly T[],
) {
  const owned = placements.filter(piece => !piece["isMirrored"]);
  const groups = startingRules.map(([key, category, label, baseline]) => {
    const free = access[key] === "freeBaseline";
    const selected = owned.filter(piece => piece["category"] === category);
    const extra = selected.some(piece => piece["pieceKey"] !== null);
    const hint = key === "dieType" && free && extra
      ? "The additional die rules do not unlock another output die. Check any damage bonuses separately."
      : key === "dieType" && selected.length > 1
        ? "Use a die that the attack can access. Apply any separate damage bonuses only where they fit."
        : "";
    return { key, label, free, baseline, selected, hint };
  });
  const extras = owned.filter(piece => !startingRules.some(([key, category]) =>
    piece["category"] === category && (access[key] !== "freeBaseline" || piece["pieceKey"] === null)));
  return { groups, extras };
}
