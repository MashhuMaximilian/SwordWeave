import { z } from "zod";
import {
  addBudgetLine, budgetRoles, emptySubtotal, encounterUnits as units, participantSchema, participantTotals,
  pinKey, sideBudget, uniqueParticipants, type BudgetRole, type ExternalTotals,
} from "./budget";
import {
  actorMarkerSchema,
  guestMarkerSchema,
  objectiveSchema,
  clockSchema,
  journalSchema,
} from "./run-state";
export const phases = ["Council", "Fast", "Measured", "Heavy"] as const;
export const encounterDefinitionSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    visibility: z.enum(["PUBLIC", "FOLLOWERS_ONLY", "PRIVATE"]).default("PRIVATE"),
    note: z.string().max(5000).default(""),
    partyBu: units.nullable().default(null),
    partyItemBu: units.nullable().default(null),
    partySize: z.number().int().min(1).max(10000).nullable().default(null),
    budgetSource: z
      .enum(["manual", "characters", "override"])
      .default("manual"),
    characterIds: z.array(z.uuid().toLowerCase()).max(30).default([]),
    // Historical encounters contain only partyItemBu and pinned opponents.
    // Additional participants and pin assignments live in the preparation,
    // leaving encounter_entries and its version/quantity semantics untouched.
    participants: z.array(participantSchema).max(400).optional(),
    oppositionRoles: z.record(z.string().max(64), z.enum(budgetRoles)).optional(),
    entries: z
      .array(
        z
          .object({
            templateId: z.uuid().toLowerCase(),
            version: z.number().int().positive(),
            quantity: z.number().int().min(1).max(200),
          })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict()
  .superRefine((d, c) => {
    if (d.entries.reduce((n, e) => n + e.quantity, 0) > 200)
      c.addIssue({
        code: "custom",
        message:
          "Split encounters larger than 200 creatures into separate runs.",
      });
    if (new Set(d.characterIds).size !== d.characterIds.length)
      c.addIssue({ code: "custom", message: "Duplicate party character." });
    const pins = new Set(d.entries.map(pinKey));
    if (Object.keys(d.oppositionRoles ?? {}).some(key => !pins.has(key)))
      c.addIssue({ code: "custom", message: "Remove the assignment for an absent opponent." });
    if (d.participants?.some(row => row.characterId &&
      (row.side !== "party" || !d.characterIds.includes(row.characterId))))
      c.addIssue({ code: "custom", message: "An attached participant requires a selected party character." });
    try {
      uniqueParticipants(d.participants ?? []);
    } catch (error) {
      c.addIssue({ code: "custom", message: (error as Error).message });
    }
    if (
      new Set(d.entries.map((e) => `${e.templateId}:${e.version}`)).size !==
      d.entries.length
    )
      c.addIssue({
        code: "custom",
        message:
          "Adjust the quantity of an existing creature instead of adding it twice.",
      });
  });
export type EncounterDefinition = z.infer<typeof encounterDefinitionSchema> & {
  /** Read projection only. Never accepted by the strict save schema. */
  externalTotals?: ExternalTotals;
};
export type CreatureSummary = {
  imageUrl?: string | null;
  templateId: string;
  version: number;
  name: string;
  budget: number;
  itemBu: number;
  maximum: number;
  environment?: string;
  role?: string;
  classification?: string;
  independent?: boolean;
  budgetRole?: BudgetRole;
  tactics?: string;
  unavailable?: boolean;
};
export function appraiseRoster(
  d: Pick<EncounterDefinition, "entries" | "oppositionRoles">,
  creatures: CreatureSummary[],
  support = emptySubtotal(),
) {
  const roster = { ...support };
  let count = 0,
    largest = 0,
    missing = false;
  for (const e of d.entries) {
    count += e.quantity;
    const c = creatures.find(
      (c) => c.templateId === e.templateId && c.version === e.version,
    );
    if (!c || c.unavailable) {
      missing = true;
      continue;
    }
    const role = d.oppositionRoles?.[pinKey(e)] ?? c.budgetRole ?? "primary";
    addBudgetLine(roster, {
      role, budget: c.budget, itemBu: c.itemBu, independent: c.independent ?? true,
    }, e.quantity);
    if (role === "primary") largest = Math.max(largest, c.budget);
  }
  return {
    opposition: sideBudget(0, 0, 0, roster), count, missing,
    largestShare: roster.baseBu ? largest / roster.baseBu : 0,
  };
}
export function appraiseEncounter(
  d: EncounterDefinition,
  creatures: CreatureSummary[],
) {
  const source = d.externalTotals ?? participantTotals(d.participants);
  const party = sideBudget(d.partyBu, d.partyItemBu, d.partySize, source.party);
  const { opposition, count, missing, largestShare } = appraiseRoster(d, creatures, source.opposition);
  const enemyBu = opposition.baseBu!;
  const enemyItemBu = opposition.itemBu!;
  const enemyTotal = opposition.total!;
  const partyTotal = party.total;
  return {
    party, opposition,
    enemyBu,
    enemyItemBu,
    enemyTotal,
    partyTotal,
    count,
    missing,
    difference:
      partyTotal !== null && !missing ? enemyTotal - partyTotal : null,
    ratio:
      partyTotal !== null && partyTotal > 0 && !missing
        ? enemyTotal / partyTotal
        : null,
    largestShare,
  };
}
/** A run has one record per pinned copy. Preserve the role assigned when the
 * run began without reloading current templates or using current Vitality. */
export function appraiseRun(
  party: Omit<EncounterDefinition, "entries">,
  members: readonly {
    id: string; name: string; budget?: number; itemBu?: number; unavailable?: boolean;
    budgetRole?: BudgetRole; independent?: boolean;
  }[],
) {
  const entries = members.map(member => ({ templateId: member.id, quantity: 1, version: 1 }));
  return appraiseEncounter({ ...party, entries, oppositionRoles: {} }, members.map(member => ({
    templateId: member.id, version: 1, name: member.name, maximum: 0,
    budget: member.budget ?? 0, itemBu: member.itemBu ?? 0,
    unavailable: Boolean(member.unavailable || member.budget === undefined || member.itemBu === undefined),
    budgetRole: member.budgetRole ?? "primary", independent: member.independent ?? true,
  })));
}
export const runMutationSchema = z
  .object({
    opId: z.uuid(),
    baseRevision: z.number().int().nonnegative().max(2147483646),
    changes: z
      .array(
        z
          .object({
            field: z
              .string()
              .regex(
                /^(round|phase|completed|notes|(?:actor|party|guest|objective|clock|log):[a-f0-9-]{36})$/,
              ),
            value: z.unknown().nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(64),
  })
  .strict()
  .superRefine((m, c) => {
    if (new Set(m.changes.map((c) => c.field)).size !== m.changes.length)
      c.addIssue({ code: "custom", message: "Duplicate fields." });
    for (const change of m.changes) {
      let valid = true;
      if (change.field === "round")
        valid = z
          .number()
          .int()
          .positive()
          .max(2147483646)
          .safeParse(change.value).success;
      else if (change.field === "phase")
        valid = z.enum(phases).safeParse(change.value).success;
      else if (change.field === "completed")
        valid = z.boolean().safeParse(change.value).success;
      else if (change.field === "notes")
        valid = z.string().max(10000).safeParse(change.value).success;
      else if (change.value !== null)
        valid = (
          change.field.startsWith("guest:")
            ? guestMarkerSchema
            : change.field.startsWith("objective:")
              ? objectiveSchema
              : change.field.startsWith("clock:")
                ? clockSchema
                : change.field.startsWith("log:")
                  ? journalSchema
                  : actorMarkerSchema
        ).safeParse(change.value).success;
      if (!valid)
        c.addIssue({ code: "custom", message: "Invalid encounter marker." });
    }
  });
