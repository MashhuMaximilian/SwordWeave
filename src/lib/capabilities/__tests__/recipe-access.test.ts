import { describe, expect, it } from "vitest";
import { recipeRole } from "../recipe-access";

const die = {
  name: "Standard Die Block",
  category: "INTENSITY_DICE",
  mechanicalOutputText: "Unlock [1d6] damage or healing output.",
  mechanicalRule: { family: "DICE", bindings: { dice: "1d6" } },
};
const grant = { role: "OUTPUT", primitive: die };

describe("die selection in a composition", () => {
  it("only replaces the applicable permission, even inside old OUTPUT slots", () => {
    const bonus = { role: "OUTPUT", primitive: { category: "INTENSITY_DICE", mechanicalOutputText: "Add +1d6 to Action.Damage." } };
    const source = { role: "OUTPUT", primitive: { category: "OUTPUT", mechanicalOutputText: "Deal 7 damage on a failed save." } };
    const mirrored = { ...grant, isMirrored: true };
    const old = [grant, bonus, source, mirrored];
    expect(old.filter(slot => recipeRole(slot) !== "OUTPUT")).toEqual([bonus, source, mirrored]);
    expect(old.map(slot => slot.role)).toEqual(["OUTPUT", "OUTPUT", "OUTPUT", "OUTPUT"]);
  });

  it("keeps an ambiguous or restricted source for the table to inspect", () => {
    expect(recipeRole({ ...grant, primitive: { ...die, mechanicalOutputText: "Unlock [1d8] damage or healing output." } })).toBe("OTHER");
    expect(recipeRole({ ...grant, primitive: { ...die, mechanicalRule: { ...die.mechanicalRule, conditionText: "Only in a storm" } } })).toBe("OTHER");
  });

  it("recognizes an actual die in an old miscellaneous slot without changing other roles", () => {
    expect(recipeRole({ ...grant, role: "OTHER" })).toBe("OUTPUT");
    for (const [category, role] of [["VERB_TIER", "VERB"], ["RANGE", "RANGE"], ["DOMAIN", "DOMAIN"]] as const)
      expect(recipeRole({ role: "OTHER", primitive: { category } })).toBe(role);
  });
});
