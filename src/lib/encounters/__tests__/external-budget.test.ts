import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EncounterBudgetReadout } from "@/components/encounters/encounter-budget-readout";
import { EncounterParticipants } from "@/components/encounters/encounter-participants";
import { sharePreparation } from "../access";
import { pinKey, uniqueParticipants, type EncounterParticipant } from "../budget";
import { appraiseEncounter, appraiseRun, encounterDefinitionSchema } from "../model";

const uuid = (n: number) => "10000000-0000-4000-8000-" + n.toString().padStart(12, "0");
const companion: EncounterParticipant = {
  id: uuid(1), characterId: uuid(11), side: "party", name: "Thistle",
  role: "companion", budget: 75, itemBu: 0, independent: true,
};
const cart: EncounterParticipant = {
  ...companion, id: uuid(2), name: "Reed cart", role: "vehicle", budget: 100, independent: false,
};
const expedition = {
  name: "Under the reed bridge", partyBu: 127, partyItemBu: 34, partySize: 1,
  characterIds: [uuid(11), uuid(12)],
  participants: [
    companion, { ...companion, id: uuid(3), name: "Sedge", budget: 50 },
    cart, { ...cart, characterId: uuid(12) },
  ],
};

describe("encounter accounting", () => {
  it("counts a shared vehicle once and adds no actor for its crewed functions", () => {
    const document = encounterDefinitionSchema.parse(expedition);
    const result = appraiseEncounter(document, []);
    expect(result.party).toEqual({ baseBu: 127, itemBu: 34, companionBu: 125,
      vehicleBu: 100, otherBu: 0, externalBu: 259, total: 386, actors: 3 });
    expect(document.partyBu).toBe(127);
    expect(document.partyItemBu).toBe(34);
    expect(result.partyTotal).toBe(386);
  });

  it("counts the equipment on a primary participant with an attachment link exactly once", () => {
    const linked = { ...companion, itemBu: 8 };
    const primary = { ...linked, role: "primary" as const };
    const doc = encounterDefinitionSchema.parse({ ...expedition, participants: [linked, primary, linked] });
    expect(appraiseEncounter(doc, []).party).toMatchObject({
      baseBu: 202, itemBu: 42, companionBu: 0, actors: 2, total: 244,
    });
    expect(uniqueParticipants([primary, linked])).toEqual([primary]);
    expect(uniqueParticipants([cart, { ...cart, role: "companion" }])).toEqual([cart]);
  });

  it("uses the same copy identity with either spelling of a UUID", () => {
    const id = "abcd1234-0000-4000-8000-000000000001";
    const draft = encounterDefinitionSchema.parse({
      ...expedition, participants: [{ ...cart, id }, { ...cart, id: id.toUpperCase() }],
    });
    expect(appraiseEncounter(draft, []).party.vehicleBu).toBe(100);
    expect(encounterDefinitionSchema.safeParse({
      ...expedition, participants: [], characterIds: [id, id.toUpperCase()],
    }).success).toBe(false);
  });

  it("charges equipment on each distinct copy and respects the explicit role of each pinned group", () => {
    const entries = [
      { templateId: uuid(4), version: 3, quantity: 2 },
      { templateId: uuid(5), version: 2, quantity: 1 },
      { templateId: uuid(6), version: 1, quantity: 1 },
    ];
    const opposition = { id: uuid(8), name: "Signal chain", side: "opposition", role: "other", budget: 20, itemBu: 2, independent: false };
    const doc = encounterDefinitionSchema.parse({
      ...expedition, entries, participants: [...expedition.participants, opposition],
      oppositionRoles: { [pinKey(entries[1]!)]: "companion" },
    });
    const creatures = entries.map((entry, index) => ({
      ...entry, name: "Lookout " + index, budget: 25, itemBu: 4, maximum: 13,
      independent: index !== 2, budgetRole: index === 2 ? "vehicle" as const : "primary" as const,
    }));
    const a = appraiseEncounter(doc, creatures);
    expect(a.opposition).toEqual({
      baseBu: 50, companionBu: 25, vehicleBu: 25, itemBu: 18, otherBu: 20,
      externalBu: 88, total: 138, actors: 3,
    });
    expect(a.difference).toBe(-248);
    expect(a.ratio).toBe(138 / 386);
    const safe = sharePreparation(doc);
    expect(safe).not.toHaveProperty("participants");
    for (const secret of ["Thistle", "Reed cart", "Signal chain", uuid(1), uuid(11)])
      expect(JSON.stringify(safe)).not.toContain(secret);
    expect(appraiseEncounter(safe, creatures)).toEqual(a);
    expect(encounterDefinitionSchema.safeParse(safe).success).toBe(false);
    const members = creatures.flatMap((c, i) => Array.from({ length: c.quantity }, (_, n) =>
      ({ ...c, id: uuid(50 + i * 10 + n), budgetRole: i === 1 ? "companion" as const : c.budgetRole })));
    expect(appraiseRun(safe, members)).toEqual(a);
    expect(appraiseRun(safe, [...members, { id: uuid(99), name: "Removed", unavailable: true }]).difference).toBeNull();
  });

  it("rejects conflicting copies, orphaned attachments, false pin assignments and unsafe sums", () => {
    for (const input of [
      { participants: [cart, { ...cart, budget: 101 }] },
      { participants: [{ ...cart, side: "opposition" }] },
      { characterIds: [] }, { oppositionRoles: { wrong: "primary" } },
      { participants: [{ ...cart, itemBu: -1 }] },
    ]) expect(encounterDefinitionSchema.safeParse({ ...expedition, ...input }).success).toBe(false);
    const doc = encounterDefinitionSchema.parse({ ...expedition, partyBu: Number.MAX_SAFE_INTEGER });
    expect(() => appraiseEncounter(doc, [])).toThrow(/numeric safety/);
  });

  it("renders a readable breakdown and offers only unselected owner copies", () => {
    const draft = encounterDefinitionSchema.parse(expedition);
    const html = renderToStaticMarkup(createElement(EncounterBudgetReadout, { draft, appraisal: appraiseEncounter(draft, []) }));
    for (const word of ["Item BU", "Companion BU", "Vehicle BU", "External BU", "Independent actors", "386", "259"]) {
      expect(html).toContain(word);
    }
    const editor = renderToStaticMarkup(createElement(EncounterParticipants, {
      side: "party", participants: [companion], attached: [companion, cart], onChange: () => undefined,
    }));
    expect(editor).toContain("Add Reed cart");
    expect(editor).not.toContain("Add Thistle");
    expect(editor).toContain("Linked play copy");
  });
});
