import { listOwnerCharacterCompanionCopies } from "@/lib/character/companions";
import { evaluateCondition } from "@/lib/engine/condition-evaluator";
import { monsterCopyDefinition } from "@/lib/monsters/copy-definition";
import { monsterArtwork } from "@/lib/monsters/art";
import { resolveMonsterComposition } from "@/lib/monsters/composition";
import { resolveMonsterPlay } from "@/lib/monsters/play";
import type { MonsterSlot } from "@/lib/monsters/resolve";
import type { PinnedDefinition } from "@/lib/monsters/service";
import type { PlayOverrides } from "@/lib/play-state/model";
import { mechanicalDescriptionFromModifiers } from "@/lib/primitives/mechanical-rule";
import { mirrorConsequence } from "@/lib/character/mirror-suggestions";
import { monsterCompositionBranches, type Branch } from "@/lib/monsters/saved-composition";
import { monsterSupplyKeys } from "@/lib/monsters/resolve";
import { bestiarySummary, operationNotes } from "@/lib/monsters/profile";
import { monsterResourceTargets } from "@/lib/play-state/resource-links";
import { printableAttacks, printableResources } from "./play-details";
import type { CharacterPdfCompanion } from "./types";

type OwnedCopy = Awaited<ReturnType<typeof listOwnerCharacterCompanionCopies>>[number]["copy"];

/** Use only the same saved graph the play sheet can display. An old missing
 * link should leave an explicit note, never a guess from today's Library. */
function savedDescriptions(saved: Record<string, unknown> = {}) {
  // Avoid arbitrary fallback fields, editor metadata and private notes.
  const text = ["mechanicalOutputText", "description", "narrativeDescription", "verboseDescription", "narrativeRule"]
    .map(field => saved[field]).filter((v): v is string => typeof v === "string" && !!v.trim());
  return [...new Set(text)].join("\n\n");
}

function printableComponents(definition: PinnedDefinition, slots: MonsterSlot[]) {
  const components: CharacterPdfCompanion["components"] = [];
  const roots = new Map(monsterCompositionBranches(definition, slots).map(branch => [branch.reference, branch]));
  const included = new Set([...roots.values()].map(branch => branch.pin.key));
  const names = new Map<string, Set<string>>();
  for (const slot of slots) {
    for (const [key, name] of Object.entries(slot.supplyNames ?? {})) {
      if (!name?.trim()) continue;
      const values = names.get(key) ?? new Set<string>();
      values.add(name);
      names.set(key, values);
    }
  }

  function add(branch: Branch, parent?: string) {
    const { pin, reference } = branch;
    if (pin.kind === "primitive" || branch.truncated) return;
    if (parent && included.has(pin.key)) return;
    included.add(pin.key);
    const saved = pin.fallback ?? {};
    const label = [pin.name, saved["name"]].find((text): text is string =>
      typeof text === "string" && !!text.trim() && text !== pin.id);
    const prose = savedDescriptions(saved);
    const name = label ?? "Unnamed saved " + pin.kind;
    const note = [parent && "Part of " + parent, reference.isMirrored && "Mirrored",
      typeof prose === "string" ? prose : "", !label && "Check the saved copy for its original name."];
    components.push({ name, kind: pin.kind, quantity: reference.quantity, description: note.filter(Boolean).join("\n\n") });
    for (const child of branch.children) add(child, name);
  }

  for (const reference of definition.references) {
    if (reference.kind === "PRIMITIVE") continue;
    const root = roots.get(reference);
    if (root) { add(root); continue; }
    const kind = reference.kind.toLowerCase();
    const available = names.get(`${kind}:${reference.id}`);
    const name = !definition.componentPins?.length && available?.size === 1 ? [...available][0] : null;
    components.push({ kind, name: name ?? "Unresolved saved " + kind, quantity: reference.quantity,
      description: name ? "" : "This reference is incomplete. Check the original play copy before using it." });
  }
  return components;
}

/** Render the same pinned definition and saved state as the monster play sheet. */
export function createCharacterPdfCompanion(copy: Pick<OwnedCopy, "id" | "name" | "templateId" | "templateVersionId" | "templateVersion" | "currentVitality">,
  definition: PinnedDefinition, slots: MonsterSlot[], overrides: PlayOverrides): CharacterPdfCompanion {
  const { sheet, occurrences, context } = resolveMonsterPlay(definition, slots, overrides, copy.currentVitality);
  const totals = sheet.resolved.totals;
  const components = printableComponents(definition, slots);
  const descriptions = new Map<MonsterSlot, Set<string>>();
  function collect(branch: Branch) {
    if (branch.slot) {
      const text = descriptions.get(branch.slot) ?? new Set<string>();
      const prose = savedDescriptions(branch.pin.fallback ?? {});
      if (prose) text.add(prose);
      descriptions.set(branch.slot, text);
    }
    branch.children.forEach(collect);
  }
  monsterCompositionBranches(definition, slots).forEach(collect);
  const rules = slots.map(slot => {
    const rule = slot.mechanicalDescription || mechanicalDescriptionFromModifiers(slot.hardModifiers);
    const original = slot.isMirrored && rule ? `Original rule: ${rule}` : rule;
    const effective = slot.isMirrored ? [mirrorConsequence({ id: slot.primitiveId, buCost: slot.buCost,
      mirrorVector: slot.mirrorVector, hardModifiers: slot.hardModifiers }), original].filter(Boolean).join("\n\n") : original;
    const description = [...new Set([effective, ...(descriptions.get(slot) ?? [])].filter(Boolean))].join("\n\n");
    const source = [...new Set(monsterSupplyKeys(slot).flatMap(path => path.slice(0, -1)))]
      .map(key => slot.supplyNames?.[key]).filter(Boolean).join(" / ");
    return { name: slot.name, quantity: slot.quantity, mirrored: slot.isMirrored, description, source };
  });
  const consequences = occurrences.filter(occurrence => occurrence.status !== "resolved" &&
    (occurrence.manualOverride ?? (occurrence.source === "sheet-auto"
      ? evaluateCondition(occurrence.modifiers[0]?.condition as never, context) : occurrence.active)))
    .map(occurrence => ({
      title: occurrence.title, description: occurrence.description,
      effect: [mechanicalDescriptionFromModifiers(occurrence.modifiers),
        ...(occurrence.restrictions ?? []).map(restriction => restriction.reason)].filter(Boolean).join("\n\n"),
      recovery: occurrence.recovery ?? "",
      duration: { manual: "Manual resolution", short_rest: "Until short rest", long_rest: "Until long rest" }[occurrence.durationTier],
    }));
  const portraitUrl = monsterArtwork({ ...definition, id: copy.templateId ?? undefined });
  return { vehicle: definition.profile?.nature === "VEHICLE", baseBudget: definition.budget,
    name: copy.name, templateName: definition.name, templateVersion: copy.templateVersion,
    ...(portraitUrl ? { portraitKey: copy.templateVersionId ?? copy.id, portraitUrl,
      ...(definition.portraitFrame ? { portraitFrame: definition.portraitFrame } : {}) } : {}),
    attacks: printableAttacks(totals["proficiency_bonus"] ?? sheet.pb, sheet.attacks,
      definition.profile?.operation === "CREWED" || definition.profile?.operation === "MIXED"),
    resources: printableResources(overrides, monsterResourceTargets({ ...definition, resolvedSlots: slots })),
    ...(definition.profile ? { identity: bestiarySummary(definition.profile), operationNotes: operationNotes(definition.profile) } : {}),
    concept: definition.concept, size: definition.size, attributes: sheet.attributes,
    vitality: { current: sheet.currentVitality, max: sheet.maximum }, speed: totals["speed"] ?? 0,
    proficiencyBonus: totals["proficiency_bonus"] ?? sheet.pb,
    attackBonus: totals["attack_bonus"] ?? 0, saveDc: totals["save_dc"] ?? 0,
    saves: { physical: totals["physical_saving_throw"] ?? 0,
      mental: totals["mental_saving_throw"] ?? 0, magical: totals["magical_saving_throw"] ?? 0 },
    practices: sheet.practices.map(practice => ({ name: practice.practice, total: practice.total,
      training: practice.attribute.toLowerCase() === definition.proficientAttribute ? 1 : 0 })),
    components, rules, consequences };
}

/** The ownership-scoped reader selects saved overrides without creating a play state. */
export async function loadCharacterPdfCompanions(characterId: string, clerkUserId: string): Promise<CharacterPdfCompanion[]> {
  const copies = await listOwnerCharacterCompanionCopies(characterId, clerkUserId);
  const pinned = new Map<string, { definition: PinnedDefinition; slots: MonsterSlot[] }>();
  const companions: CharacterPdfCompanion[] = [];
  for (const { copy, overrides } of copies) {
    const key = copy.templateVersionId ?? copy.id;
    let material = pinned.get(key);
    if (!material) {
      const definition = await monsterCopyDefinition(copy);
      const slots = definition.resolvedSlots ?? await resolveMonsterComposition(definition, clerkUserId, undefined, {
        trustedPinnedComposition: !!copy.templateVersionId && Array.isArray(definition.componentPins),
      });
      material = { definition, slots };
      pinned.set(key, material);
    }
    companions.push(createCharacterPdfCompanion(copy, material.definition, material.slots, overrides ?? {}));
  }
  return companions;
}
