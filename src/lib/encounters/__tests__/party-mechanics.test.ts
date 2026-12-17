import { describe, expect, it } from "vitest";
import { partyMechanics } from "../party-mechanics";
import type { WorkspaceGraph } from "@/lib/character/workspace/model";
function graph(): WorkspaceGraph {
  return {
    characterId: "character",
    revision: 1,
    nodes: [
      {
        key: "primitive:1",
        kind: "primitive",
        id: "1",
        name: "Fire",
        bu: 4,
        versionId: "pin",
        latestVersionId: null,
        userId: null,
        description: "",
        data: {
          mechanicalRule: { family: "DOMAIN_ACCESS" },
          mechanicalOutputText: "Grant Tier I access to fire.",
        },
      },
      {
        key: "primitive:2",
        kind: "primitive",
        id: "2",
        name: "Tier II verbs",
        bu: 8,
        versionId: "pin",
        latestVersionId: null,
        userId: null,
        description: "",
        data: { mechanicalRule: { family: "VERB_ACCESS" } },
      },
      {
        key: "primitive:3",
        kind: "primitive",
        id: "3",
        name: "d6",
        bu: 4,
        versionId: "pin",
        latestVersionId: null,
        userId: null,
        description: "",
        data: {
          mechanicalRule: { family: "DICE" },
          mechanicalOutputText: "Use a d6 output die.",
        },
      },
    ],
    edges: [1, 2, 3].map((id) => ({
      id: String(id),
      parent: null,
      child: `primitive:${id}` as const,
      category: "ALL",
      order: id,
      isMirrored: false,
    })),
  };
}
describe("party owned mechanics snapshot", () => {
  it("uses the pinned authored grants without inferring extra permissions", () => {
    expect(partyMechanics(graph())).toEqual({
      domains: ["Fire — Grant Tier I access to fire."],
      verbTiers: ["Tier II verbs"],
      ranges: [],
      diceTypes: [expect.stringContaining("d6 — Use a d6 output die. — Check the source")],
    });
  });
  it("uses each applicable pin, keeps bonuses separate and avoids the current unowned die", () => {
    const g = graph();
    const die = (size: number) => ({
      name: "Die " + size, versionId: "pin" + size, category: "INTENSITY_DICE",
      mechanicalRule: { family: "DICE", bindings: { dice: "1d" + size } },
    });
    g.nodes[2]!.data = {
      ...die(12), workspaceVersionIssue: "Conflicting versions",
      workspaceRuleVariants: [die(6), die(8), { ...die(20), mechanicalOutputText: "Add +1d20 to damage." }],
    };
    g.edges[2]!.versionId = "pin6";
    for (const pin of ["pin8", "pin20", "missing"]) {
      g.edges.push({ ...g.edges[2]!, versionId: pin, id: pin });
    }
    const rules = partyMechanics(g, 4).diceTypes;
    expect(rules).toHaveLength(3);
    expect(rules.join(" ")).toContain("4d6 per eligible hit");
    expect(rules.join(" ")).toContain("4d8 per eligible hit");
    expect(rules.join(" ")).toContain("Add +1d20 to damage. — Check");
    expect(rules.join(" ")).not.toMatch(/4d12|4d20/);
  });
  it("omits mirrored and unreachable rules", () => {
    const g = graph();
    g.edges[0]!.isMirrored = true;
    g.edges = g.edges.filter((e) => e.child !== "primitive:3");
    expect(partyMechanics(g)).toEqual({
      domains: [],
      verbTiers: ["Tier II verbs"],
      ranges: [],
      diceTypes: [],
    });
  });
  it("deduplicates multiple ownership paths but preserves a normal path beside a mirror", () => {
    const g = graph();
    g.edges.push({ ...g.edges[0]!, id: "mirror", isMirrored: true });
    expect(partyMechanics(g).domains).toHaveLength(1);
  });

  it("shows pinned Close rules and the current guidance without granting mirrored reach", () => {
    const g = graph();
    const close = g.nodes[2]!;
    close.name = "Close Range";
    close.data = { mechanicalRule: { family: "RANGE" }, mechanicalOutputText: "Set maximum range to Close." };
    expect(partyMechanics(g).ranges[0]).toMatch(/Close Range — Set maximum range to Close.*10 ft/);
    g.edges[2]!.isMirrored = true;
    expect(partyMechanics(g).ranges).toEqual([]);
  });
});
