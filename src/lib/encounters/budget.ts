import { z } from "zod";

export const encounterUnits = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const budgetRoles = ["primary", "companion", "vehicle", "other"] as const;
export type BudgetRole = (typeof budgetRoles)[number];
export const roleLabel: Record<BudgetRole, string> = {
  primary: "Primary participant", companion: "Companion or mount", vehicle: "Vehicle", other: "Other external BU",
};

/** The identity is a play copy for a character link, or a fresh local UUID
 * for a manual row. Roles, labels, operators and template IDs are not IDs. */
export const participantSchema = z.object({
  id: z.uuid().toLowerCase(),
  characterId: z.uuid().toLowerCase().optional(),
  name: z.string().trim().max(200),
  side: z.enum(["party", "opposition"]),
  role: z.enum(budgetRoles),
  budget: encounterUnits,
  itemBu: encounterUnits,
  independent: z.boolean(),
}).strict();
export type EncounterParticipant = z.infer<typeof participantSchema>;
export type BudgetLine = Pick<EncounterParticipant, "budget" | "itemBu" | "role" | "independent">;

export function pinKey(entry: { templateId: string; version: number }) {
  return entry.templateId + ":" + entry.version;
}

export const emptySubtotal = () => ({
  baseBu: 0, itemBu: 0, companionBu: 0, vehicleBu: 0, otherBu: 0, actors: 0,
});
export type BudgetSubtotal = ReturnType<typeof emptySubtotal>;
export type ExternalTotals = { party: BudgetSubtotal; opposition: BudgetSubtotal };

export function addBudgetLine(subtotal: BudgetSubtotal, line: BudgetLine, quantity = 1) {
  const field = line.role === "primary" ? "baseBu" : line.role === "vehicle" ? "vehicleBu"
    : line.role === "companion" ? "companionBu" : "otherBu";
  subtotal[field] += line.budget * quantity;
  subtotal.itemBu += line.itemBu * quantity;
  if (line.independent) subtotal.actors += quantity;
}

/** Additional rows are opt-in. A separate primary listing takes precedence
 * over a link, and a vehicle's base is never also charged as a mount. */
export function uniqueParticipants(rows: readonly EncounterParticipant[]) {
  const byCopy = new Map<string, EncounterParticipant>();
  const priority: Record<BudgetRole, number> = { primary: 3, vehicle: 2, companion: 1, other: 0 };
  for (const row of rows) {
    const previous = byCopy.get(row.id);
    if (previous && (previous.side !== row.side || previous.budget !== row.budget ||
      previous.itemBu !== row.itemBu || previous.independent !== row.independent)) {
      throw new Error("The same participant has conflicting sides, budgets or actions.");
    }
    if (!previous) byCopy.set(row.id, row);
    else {
      const source = previous.characterId ? previous : row;
      const role = priority[row.role] > priority[previous.role] ? row.role : previous.role;
      byCopy.set(row.id, { ...source, role });
    }
  }
  return [...byCopy.values()];
}

/** Public preparations and live runs retain the totals only. IDs, names
 * and individual costs are private to the preparation's owner. */
export function participantTotals(rows: readonly EncounterParticipant[] = []): ExternalTotals {
  const totals = { party: emptySubtotal(), opposition: emptySubtotal() };
  for (const row of uniqueParticipants(rows)) addBudgetLine(totals[row.side], row);
  return totals;
}

export function sideBudget(
  base: number | null, equipment: number | null, primaryActors: number | null,
  extras: BudgetSubtotal,
) {
  const { companionBu, vehicleBu, otherBu } = extras;
  const baseBu = base === null ? null : base + extras.baseBu;
  const itemBu = equipment === null ? null : equipment + extras.itemBu;
  const actors = primaryActors === null ? null : primaryActors + extras.actors;
  const externalBu = itemBu === null ? null : itemBu + companionBu + vehicleBu + otherBu;
  const total = baseBu === null || externalBu === null ? null : baseBu + externalBu;
  const values = { baseBu, itemBu, companionBu, vehicleBu, otherBu, externalBu, total, actors };
  if (Object.values(values).some(value => value !== null && (!Number.isSafeInteger(value) || value < 0)))
    throw new Error("Encounter BU exceeds numeric safety.");
  return values;
}

export type SideBudget = ReturnType<typeof sideBudget>;
export const budgetRows = [
  ["baseBu", "Base BU"],
  ["itemBu", "Item BU"],
  ["companionBu", "Companion BU"],
  ["vehicleBu", "Vehicle BU"],
  ["otherBu", "Other BU"],
  ["externalBu", "External BU"],
  ["total", "Combined BU"],
  ["actors", "Independent actors"],
] as const;
