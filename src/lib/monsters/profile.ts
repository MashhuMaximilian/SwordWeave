import { z } from "zod";

export const bestiaryNatures = ["CREATURE", "CONSTRUCT", "VEHICLE", "OTHER"] as const;
export const bestiaryRoles = ["MONSTER", "NPC", "MOUNT", "COMPANION"] as const;
export const bestiaryOperations = ["INDEPENDENT", "CREWED", "MIXED"] as const;

const capacity = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional();
export const operationNoteLimit = 2000;
const note = z.string().max(operationNoteLimit).optional();
export const bestiaryProfileSchema = z.object({
  nature: z.enum(bestiaryNatures),
  roles: z.array(z.enum(bestiaryRoles)).max(bestiaryRoles.length)
    .refine(roles => new Set(roles).size === roles.length, "Select each role once."),
  operation: z.enum(bestiaryOperations),
  autonomy: note,
  requirements: note,
  resolution: note,
  movement: note,
  crew: capacity,
  passengers: capacity,
  load: capacity,
  damage: note,
  occupants: note,
  loss: note,
  repair: note,
}).strict().superRefine((profile, ctx) => {
  if (requiresAutonomy(profile) && !profile.autonomy?.trim()) {
    ctx.addIssue({ code: "custom", path: ["autonomy"], message: "Name the functions that can act independently." });
  }
});

export type BestiaryProfile = z.infer<typeof bestiaryProfileSchema>;
export type BestiaryIdentity = Pick<BestiaryProfile, "nature" | "roles" | "operation">;
export const bestiaryFilterSchema = z.object({
  bestiaryNature: z.enum(bestiaryNatures).optional(),
  bestiaryRole: z.enum(bestiaryRoles).optional(),
  bestiaryOperation: z.enum(bestiaryOperations).optional(),
});
export type BestiaryFilters = z.infer<typeof bestiaryFilterSchema>;
export const bestiaryFilterKeys = ["bestiaryNature", "bestiaryRole", "bestiaryOperation"] as const;
export type BestiaryFilterValues = Partial<Record<keyof BestiaryFilters, string | undefined>>;

export function bestiaryFilterParams(values: BestiaryFilterValues) {
  const params: Record<string, string> = {};
  for (const key of bestiaryFilterKeys) if (values[key]) params[key] = values[key];
  return params;
}

// Keep legacy templates byte-identical. Their ordinary monster behavior is a
// read-time fallback, never an inferred attachment or permission.
export const defaultBestiaryProfile: BestiaryProfile = {
  nature: "CREATURE", roles: ["MONSTER"], operation: "INDEPENDENT",
};

export function bestiaryLabel(value: string) {
  return value === "NPC" ? value : value.slice(0, 1) + value.slice(1).toLowerCase();
}

export function bestiarySummary(profile?: BestiaryIdentity | null): string {
  const { nature, roles, operation } = profile ?? defaultBestiaryProfile;
  return [bestiaryLabel(nature), roles.map(bestiaryLabel).join(", "), bestiaryLabel(operation)]
    .filter(Boolean).join(" · ");
}

export function requiresAutonomy(profile: Pick<BestiaryIdentity, "nature" | "operation">) {
  return profile.operation === "MIXED" || (profile.nature === "VEHICLE" && profile.operation === "INDEPENDENT");
}

export function isIndependentActor(profile?: BestiaryProfile | null): boolean {
  if (!profile) return true;
  return profile.operation !== "CREWED" && (!requiresAutonomy(profile) || Boolean(profile.autonomy?.trim()));
}

export function operationGuidance(profile: BestiaryProfile) {
  if (profile.operation === "CREWED")
    return "An operator spends their own action and normally uses their own roll and PB. The crewed entry takes no separate turn.";
  if (!isIndependentActor(profile))
    return "Describe the autonomous functions before counting this entry as an independent actor.";
  if (profile.operation === "MIXED")
    return "Only named autonomous functions use this entry’s actions and PB. For crewed functions, an operator normally spends their own action and uses their own roll and PB.";
  if (profile.nature === "VEHICLE")
    return "Only the autonomous functions listed here use the vehicle’s own actions and PB.";
  return "This participant uses its own actions, reactions, movement and PB. Agree who directs it and when it is available.";
}

export const operatingFields = {
  autonomy: "Autonomous functions",
  requirements: "Requirements and control",
  resolution: "Roll and PB",
  movement: "Movement and reactions",
  damage: "Damage to the entry",
  occupants: "Effects on occupants",
  loss: "Loss of a function",
  repair: "Recovery or repair",
} as const;

export function operationNotes(profile?: BestiaryProfile | null): string[] {
  if (!profile) return [];
  const capacityLine = (["crew", "passengers", "load"] as const).flatMap(key =>
    profile[key] === undefined ? [] : [key === "load" ? "Cargo " + profile.load + " Load"
      : bestiaryLabel(key.toUpperCase()) + " " + profile[key]],
  ).join(" · ");
  const lines = [operationGuidance(profile)];
  if (capacityLine) lines.push(capacityLine);
  for (const key of Object.keys(operatingFields) as (keyof typeof operatingFields)[]) {
    if (key === "autonomy" && !isIndependentActor(profile)) continue;
    if (profile[key]?.trim()) lines.push(operatingFields[key] + " — " + profile[key]!.trim());
  }
  return lines;
}
