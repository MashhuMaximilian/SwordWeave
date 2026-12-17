import { attackAccess } from "@/lib/engine/attack-output";
import type { ConditionContext } from "@/lib/engine/condition-evaluator";
import type { ConsequenceBehavior } from "@/lib/character/consequences/types";
import { resolveModifiers, type ResolvedPrimitiveSlot } from "@/lib/engine/resolve-modifiers";
import { computeAllPracticeModifiers } from "@/lib/engine/practices";
import { SIZE_BASE_SPEED, SIZE_CAPACITY } from "@/lib/engine/encumbrance";
import { monsterBaselines, clampMonsterVitality, type MonsterDefinition } from "./model";
export type MonsterSlot = ResolvedPrimitiveSlot & { mechanicalDescription?:string; descriptionIsProse?:boolean; mechanicalRule?:unknown; buCost: number; mirrorBuCredit?: number; quantity: number; dependencyKey: string; item: boolean; supplyKeys?: string[][]; supplyNames?:Record<string,string>; dependencyVersions?: string[]; consequenceBehavior?: ConsequenceBehavior | null };

// An unpublished component has no version to reload. Keep the same bounded
// rule fields in the guest preview and the immutable play-copy fallback.
export function monsterComponentFallback(row: Record<string, unknown>) {
  const fields = [
    "name", "description", "narrativeRule", "verboseDescription", "narrativeDescription",
    "mechanicalRule", "mechanicalOutputText", "mechanicalTemplateText",
    "category", "buCost", "mirrorBuCredit", "hardModifiers", "isMirrorable",
    "mirrorVector", "consequenceBehavior", "isNotEquippable",
  ];
  return Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
}

export function monsterRuleFields(row: Record<string, unknown>) {
  const text = row["mechanicalOutputText"] || row["mechanicalTemplateText"];
  return {
    mechanicalRule: row["mechanicalRule"],
    mechanicalDescription: String(text || row["narrativeRule"] || row["description"] || row["name"] || ""),
    // Historical copies may retain only their description. Show it as written,
    // but do not infer a grant from a story, an example or the title.
    ...(!text ? { descriptionIsProse: true } : {}),
  };
}
/** Older play copies store individual origins instead of a list of supply paths. */
export function monsterSupplyKeys(slot: MonsterSlot): string[][] {
  return slot.supplyKeys ?? [[
    ...(slot.originItemId ? [`item:${slot.originItemId}`] : []),
    ...(slot.originHeritageId ? [`heritage:${slot.originHeritageId}`] : []),
    ...(slot.originCapabilityId ? [`capability:${slot.originCapabilityId}`] : []),
    ...(slot.originEffectId ? [`effect:${slot.originEffectId}`] : []),
    `primitive:${slot.primitiveId}`,
  ]];
}

function attackOrigin(slot: MonsterSlot) {
  return monsterSupplyKeys(slot).map(path => {
    const sources = path.slice(0, -1).map(key => {
      const name = slot.supplyNames?.[key];
      if (key.startsWith("item:")) return name ? `Item · ${name}` : "Item";
      return name || key.split(":")[0];
    });
    if (slot.item && !path.some(key => key.startsWith("item:"))) sources.unshift("Item");
    return sources.join(" → ") || "Direct";
  }).join(" / ");
}

export function monsterCost(slots: readonly MonsterSlot[]) {
  const seen = new Set<string>(); let spent = 0, itemBu = 0, mirrorCredit = 0;
  for (const s of slots) { if (seen.has(s.dependencyKey)) continue; seen.add(s.dependencyKey); const cost = s.isMirrored ? 0 : Math.max(0,s.buCost) * s.quantity; if (s.isMirrored && !s.item) mirrorCredit += Math.max(0,s.mirrorBuCredit ?? s.buCost) * s.quantity; if (s.item) itemBu += cost; else spent += cost; }
  return { spent, itemBu, mirrorCredit };
}
export function resolveMonster(definition: MonsterDefinition, slots: readonly MonsterSlot[], currentVitality?: number, conditionContext?: ConditionContext) {
  const base = monsterBaselines(definition.budget);
  if(slots.reduce((total,s)=>total+s.quantity,0)>10000)throw new Error("This composition expands beyond 10,000 runtime primitive instances. Reduce reference quantities or split it into smaller play copies.");
  const expanded = slots.flatMap(s => Array.from({ length: s.quantity }, (_, i) => ({ ...s, instanceId: `${s.dependencyKey}:${i}` })));
  const baselinePractices = computeAllPracticeModifiers(definition.attributes, definition.practiceSlices, definition.proficientAttribute.toUpperCase() as "PHYSICAL" | "MENTAL" | "MAGICAL", base.rank, new Map(), base.pb);
  const practiceSeeds = Object.fromEntries(baselinePractices.map(p=>[`skill_practice_check.${p.practice}`,p.total]));
  const resolved = resolveModifiers({ characterId: "monster", level: base.rank, pb: base.pb, attributes: definition.attributes, proficientAttribute: definition.proficientAttribute, slots: expanded, ...(conditionContext?{conditionContext}:{}), metricBaselines: { ...practiceSeeds, max_vitality: definition.baselineVitality ?? base.vitality, speed: SIZE_BASE_SPEED[definition.size], carry_capacity: SIZE_CAPACITY[definition.size] + definition.attributes.physical * 5 } });
  const maximum = Math.max(1, Math.ceil((resolved.totals["max_vitality"] ?? base.vitality)));
  if(!Number.isSafeInteger(maximum))throw new Error("Resolved Vitality exceeds numeric safety. Reduce the modifier magnitude.");
  const attributes = { physical: (resolved.totals["attribute.physical"] ?? definition.attributes.physical), mental: (resolved.totals["attribute.mental"] ?? definition.attributes.mental), magical: (resolved.totals["attribute.magical"] ?? definition.attributes.magical) };
  const finalPractices = computeAllPracticeModifiers(attributes, definition.practiceSlices, definition.proficientAttribute.toUpperCase() as "PHYSICAL" | "MENTAL" | "MAGICAL", base.rank, new Map(), resolved.totals["proficiency_bonus"]);
  const practices = finalPractices.map((p,i)=>({...p,total:p.total + (resolved.totals[`skill_practice_check.${p.practice}`] ?? baselinePractices[i]!.total) - baselinePractices[i]!.total}));
  const cost = monsterCost(slots);
  const attacks = attackAccess(slots.map(slot => ({
    key: slot.dependencyKey, name: slot.name, category: slot.category,
    rule: slot.mechanicalRule, text: slot.descriptionIsProse ? undefined : slot.mechanicalDescription,
    inactive: slot.isToggledOff || slot.quantity < 1, mirrored: slot.isMirrored,
    source: attackOrigin(slot),
  })));
  return { ...base, ...cost, attacks, availableBudget: definition.budget + cost.mirrorCredit, baseUsed: Math.min(cost.spent, definition.budget), debtUsed: Math.max(0,cost.spent-definition.budget), maximum, currentVitality: clampMonsterVitality(currentVitality ?? maximum, maximum), attributes, practices, resolved };
}
